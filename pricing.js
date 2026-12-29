const tariffBook = JSON.parse(document.querySelector('#tariff-data').textContent);
const rubles = amount => amount.toLocaleString('ru-RU') + ' ₽';
const confirmPrice = 'По согласованию';
const quoteAmount = price => (price.estimate ? 'от ' : '') + rubles(price.total);

function cardQuote(fields, tariff) {
  const index = tariff.steps.findIndex(n => fields['Тираж'] === n + ' шт.');
  const print = tariff.variants[fields['Печать']]?.[index];
  const design = fields['Макет'] === 'Готовый макет' ? 0 : tariff.fixed[fields['Макет']];
  const coating = fields['Ламинация'] === 'Без ламинации' ? 0 : tariff.extras[fields['Ламинация']];
  if (![print,design,coating].every(Number.isFinite)) return null;
  const run = tariff.steps[index];
  return {fixed:print + design + coating * run, print, design, coating, run};
}

function tariffFor(item) {
  const id = item.serviceId;
  const tariff = tariffBook[id];
  if (!tariff) return null;
  const fields = Object.fromEntries(item.rows);
  let variant, extra = 0, group;
  switch (id) {
    case 'cards': return cardQuote(fields,tariff);
    case 'retouch': {
      const work = fields['Обработка'];
      const fixed = tariff.variants[work]?.[0];
      return Number.isFinite(fixed) ? {fixed,estimate:tariff.estimates.includes(work)} : null;
    }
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
    if (spec.fixed !== undefined) return {unit:spec.fixed, total:items[i].quantity * spec.fixed, estimate:!!spec.estimate};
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
  const amount = quoteAmount({total:sum,estimate:known.some(price => price.estimate)});
  return known.length === prices.length ? 'Итого ' + amount : amount + ' + позиции по согласованию';
}
