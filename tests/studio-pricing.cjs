// Run from the repository root with node tests/studio-pricing.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const catalog = require('../content/catalog.json');
const context = {document: {querySelector: () => ({textContent:JSON.stringify(catalog.tariffs)})}};
vm.runInNewContext(fs.readFileSync('pricing.js','utf8'), context);
const {priceOrder,estimateLabel} = context;
const line = (serviceId, fields) => ({serviceId,quantity:1,rows:Object.entries(fields)});
const cards = (run,side,design,finish) => line('cards',{'Тираж':run+' шт.', 'Печать':side,'Макет':design,'Ламинация':finish});
const photo = work => line('retouch',{'Обработка':work});
const sides = {'Односторонняя':[600,1000,1900,3000], 'Двусторонняя':[900,1500,2500,4000]};
const designs = {'Готовый макет':0,'По шаблону':500,'Индивидуальный дизайн':900};
const finishes = {'Без ламинации':0,'Глянцевая':10,'Матовая':15,'Софт-тач':30};
let count = 0;
for (const [index,n] of [100,200,500,1000].entries()) {
  for (const [side,rates] of Object.entries(sides)) {
    for (const [design,flat] of Object.entries(designs)) {
      for (const [finish,each] of Object.entries(finishes)) {
        const [price] = priceOrder([cards(n,side,design,finish)]);
        assert.equal(price.total, rates[index]+flat+n*each);
        assert.equal(price.estimate, false);
        count++;
      }
    }
  }
}
assert.equal(count,96);
for (const [work,price] of Object.entries({'Лёгкая ретушь':200,'Сложная ретушь':300,
    'Восстановление старых фото':500,'Сложная реставрация':1000,'Колоризация':800,'Сканирование 600 dpi':150})) {
  const [quoted] = priceOrder([photo(work)]);
  assert.equal(quoted.total,price);
  assert.equal(quoted.estimate,price>=300);
}
const batch = cards(200,'Двусторонняя','По шаблону','Матовая');
const label = items => estimateLabel(priceOrder(items)).replace(/\s/g,' ');
assert.equal(label([batch,photo('Колоризация')]),'Итого от 5 800 ₽');
assert.equal(label([batch,batch,photo('Лёгкая ретушь')]),'Итого 10 200 ₽');
assert.equal(label([batch,photo('Сложная ретушь'),photo('нет')]),'от 5 300 ₽ + позиции по согласованию');
assert.equal(priceOrder([cards(150,'Двусторонняя','По шаблону','Матовая')])[0],null);
console.log('96 print combinations, 6 photo services and mixed totals passed');
