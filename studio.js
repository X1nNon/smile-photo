// Each line has its own file and instructions, for one print run or one photo.
(() => {
  const form = document.querySelector('.studio-form');
  const {kind, service} = form.dataset;
  const tariff = tariffBook[kind];
  const fields = form.elements;
  const note = form.querySelector('#quote-note');
  const total = form.querySelector('#item-price');
  const button = form.querySelector('button[type="submit"]');
  const cards = kind === 'cards';

  if (cards) {
    for (const [label, fee] of Object.entries(tariff.fixed)) {
      const option = label === 'Индивидуальный дизайн' ? 'Дизайн с нуля' : label;
      fields.layout.add(new Option(option + ' · +' + rubles(fee), label));
    }
    for (const [label, fee] of Object.entries(tariff.extras)) {
      fields.finish.add(new Option(label + ' · +' + rubles(fee) + '/шт.', label));
    }
  } else {
    for (const radio of fields.treatment) {
      const rate = tariff.variants[radio.value][0];
      radio.parentNode.querySelector('strong').textContent =
        (tariff.estimates.includes(radio.value) ? 'от ' : '') + rubles(rate);
    }
    const slider = document.querySelector('.comparison input');
    const compare = () => {
      slider.parentNode.style.setProperty('--split', slider.value + '%');
      slider.setAttribute('aria-valuetext', slider.value + '% чёрно-белого снимка');
    };
    slider.oninput = compare;
    window.addEventListener('pageshow', compare);
    compare();
  }

  function cardRows() {
    const rows = [['Тираж',fields.run.value + ' шт.'], ['Печать',fields.sides.value],
      ['Макет',fields.layout.value], ['Ламинация',fields.finish.value]];
    const {print,design,coating,run} = cardQuote(Object.fromEntries(rows),tariff);
    const lines = design || coating ? [['Печать · ' + run + ' шт.',print]] : [];
    if (design) lines.push(['Макет',design]);
    if (coating) lines.push(['Ламинация · ' + run + ' × ' + rubles(coating),run * coating]);
    form.querySelector('#breakdown').replaceChildren(...lines.flatMap(([label, amount]) =>
      [make('dt',label),make('dd',rubles(amount))]));
    note.textContent = design ? 'Стоимость макета учтена один раз. Перед печатью пришлём его на согласование.'
      : 'На следующем шаге прикрепите готовый макет до 8 МБ.';
    button.textContent = design ? 'Заказать с макетом' : 'Прикрепить макет';
    return rows;
  }

  function photoRows() {
    const work = fields.treatment.value;
    const scan = work === 'Сканирование 600 dpi';
    form.querySelector('#original').hidden = scan;
    const source = scan ? 'Принесу в салон' : fields.source.value;
    const next = source === 'Файл' ? 'Загрузите JPG, PNG или WebP до 8 МБ и укажите пожелания.'
      : 'Принесите оригинал в салон на проспекте Славы, 30 к1.';
    note.textContent = (tariff.estimates.includes(work)
      ? 'Цена предварительная. Точную стоимость согласуем после просмотра фото. ' : '') + next;
    button.textContent = source === 'Файл' ? 'Прикрепить фото' : 'Оставить пожелания';
    return [['Обработка',work], ['Оригинал',source]];
  }

  function update() {
    const rows = cards ? cardRows() : photoRows();
    const item = {kind, service, serviceId:kind, rows, quantity:1};
    total.textContent = quoteAmount(priceOrder([item])[0]);
    return item;
  }
  form.addEventListener('change', update);
  form.addEventListener('submit', event => { event.preventDefault(); openCheckout(update()); });
  window.addEventListener('pageshow', update);
  update();
})();
