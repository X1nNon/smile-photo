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
  const slider = document.querySelector('.comparison input');
  const examples = document.querySelectorAll('.sample-pair');
  let activeExample, previousSource;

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
    slider.addEventListener('input', compare);
  }

  function compare() {
    slider.parentNode.style.setProperty('--split', slider.value + '%');
    slider.setAttribute('aria-valuetext', slider.value + '% исходного снимка');
  }

  function showExample(key) {
    if (key !== activeExample) {
      for (const pair of examples) {
        pair.hidden = pair.dataset.example !== key;
        if (!pair.hidden) document.querySelector('#sample-caption').textContent = pair.dataset.caption;
      }
      slider.value = 50;
      activeExample = key;
    }
    compare();
  }

  function showNote(key) {
    for (const hint of note.children) hint.setAttribute('aria-hidden',hint.dataset.note !== key);
  }

  function cardRows() {
    const rows = [['Тираж',fields.run.value + ' шт.'], ['Печать',fields.sides.value],
      ['Макет',fields.layout.value], ['Ламинация',fields.finish.value]];
    const {print,design,coating,run} = cardQuote(Object.fromEntries(rows),tariff);
    form.querySelector('#print-price').textContent = rubles(print);
    form.querySelector('#layout-price').textContent = rubles(design);
    form.querySelector('#finish-price').textContent = rubles(run * coating);
    showNote(design ? 'design' : 'ready');
    button.textContent = design ? 'Заказать с макетом' : 'Прикрепить макет';
    return rows;
  }

  function photoRows() {
    const work = fields.treatment.value;
    const key = form.querySelector('[name=treatment]:checked').dataset.sample;
    showExample(key);
    const scan = key === 'scan';
    const file = fields.source[0];
    if (scan && !file.disabled) {
      previousSource = fields.source.value;
      fields.source[1].checked = true;
    } else if (!scan && file.disabled && previousSource) {
      fields.source.value = previousSource;
    }
    file.disabled = scan;
    const source = fields.source.value;
    showNote(scan ? 'scan' : tariff.estimates.includes(work) ? 'estimate' : source === 'Файл' ? 'upload' : 'bring');
    button.textContent = source === 'Файл' ? 'Прикрепить фото' : 'Оставить пожелания';
    return [['Обработка',work], ['Оригинал',source]];
  }

  function update() {
    const rows = cards ? cardRows() : photoRows();
    const item = {kind, service, serviceId:kind, rows, quantity:1, sample:activeExample};
    total.textContent = quoteAmount(priceOrder([item])[0]);
    return item;
  }
  form.addEventListener('change', update);
  form.addEventListener('submit', event => { event.preventDefault(); openCheckout(update()); });
  window.addEventListener('pageshow', update);
  update();
})();
