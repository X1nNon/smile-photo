const tariffBook = JSON.parse(document.querySelector('#tariff-data').textContent);
const rubles = amount => amount.toLocaleString('ru-RU') + ' ₽';
const confirmPrice = 'По согласованию';

function tariffFor(item) {
  const id = item.serviceId;
  const tariff = tariffBook[id];
  if (!tariff) return null;
  const fields = Object.fromEntries(item.rows);
  let variant, extra = 0, group;
  switch (id) {
    case 'document':
      if (Object.hasOwn(tariff.fixed || {}, fields['Получение'])) {
        return {fixed:tariff.fixed[fields['Получение']]};
      }
      if (fields['Получение'] === 'Отпечатки + файл') extra = tariff.extras['Файл к комплекту'];
      else if (fields['Получение'] !== 'Отпечатки') return null;
      variant = fields['Документ'];
      break;
    case 'prints': {
      const paper = fields['Бумага'];
      if (!['Матовая','Глянцевая','Сатиновая'].includes(paper)) return null;
      const size = (fields['Размер'] || '').replace(' см','');
      variant = size + ' · ' + (paper === 'Сатиновая' ? paper : 'Матовая / глянцевая');
      group = size + ' · ' + paper;
      break;
    }
    case 'copy': variant = fields['Цвет'] + ' · ' + fields['Стороны']; break;
    case 'laminate': variant = fields['Формат']; break;
    case 'scan': variant = 'Документ'; break;
    case 'binding':
      variant = fields['Брошюровка'];
      extra = tariff.extras[fields['Обложка']] || 0;
      break;
    case 'mug': variant = fields['Кружка']; break;
    case 'shirt': {
      const side = fields['Расположение'];
      if (!['На груди','На спине','С двух сторон'].includes(side)) return null;
      variant = fields['Размер принта'] + ' · ' + (side === 'С двух сторон' ? side : 'С одной стороны');
      break;
    }
    default: return null;
  }
  const rates = tariff.variants[variant];
  if (!Array.isArray(rates)) return null;
  const pack = id === 'document' ? Number(/^(\d+) /.exec(fields['В одном комплекте'] || '')?.[1]) : null;
  return {tariff, rates, pack, extra, group:id + '/' + (group || variant)};
}

function priceOrder(items) {
  const specs = items.map(tariffFor);
  const counts = new Map();
  specs.forEach((spec,i) => {
    if (spec?.group) counts.set(spec.group, (counts.get(spec.group) || 0) + items[i].quantity);
  });
  return specs.map((spec,i) => {
    if (!spec) return null;
    if (spec.fixed !== undefined) return {unit:spec.fixed, total:items[i].quantity * spec.fixed};
    const {tariff,rates,extra,pack,group} = spec;
    const quantity = counts.get(group);
    if (tariff.cap && quantity > tariff.cap) return null;
    const column = pack === null
      ? tariff.steps.filter(start => start <= quantity).length - 1
      : tariff.steps.indexOf(pack);
    if (!Number.isFinite(rates[column])) return null;
    const unit = rates[column] + extra;
    return {unit,total:items[i].quantity * unit};
  });
}

function estimateLabel(prices) {
  const known = prices.filter(Boolean);
  if (!known.length) return 'Стоимость по согласованию';
  const sum = known.reduce((total,price) => total + price.total,0);
  return known.length === prices.length ? 'Итого ' + rubles(sum) : rubles(sum) + ' + позиции по согласованию';
}
