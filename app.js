const dialog = document.querySelector('#contact');
const itemForm = document.querySelector('#item-form');
const checkout = document.querySelector('#checkout-form');
const basketView = document.querySelector('#basket-view');
const receipt = document.querySelector('#receipt');
const heading = document.querySelector('#checkout-title');
const upload = document.querySelector('#design-file');
const replyTo = document.querySelector('#reply-to');
const orderNote = document.querySelector('#order-note');
const submitOrder = document.querySelector('#checkout-submit');
const cartButton = document.querySelector('#open-cart');
const live = Boolean(checkout.dataset.endpoint);
const imageTypes = {jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp'};
let selection, chosenFiles = [], rejected = '', busy = false;
const make = (tag, text) => { const node = document.createElement(tag); node.textContent = text; return node; };
function view(panel, title) {
  for (const el of [itemForm, basketView, receipt]) el.hidden = el !== panel;
  heading.textContent = title;
  if (!dialog.open) dialog.showModal();
  heading.focus();
}
function showBadge(cart) {
  document.querySelector('#cart-count').textContent = cart.items.length;
  cartButton.setAttribute('aria-label', 'Корзина, позиций: ' + cart.items.length);
}
function displayFile() {
  document.querySelector('#attach-text').textContent = chosenFiles.length ? chosenFiles.map(file => file.name).join(', ') : (upload.multiple ? 'Выбрать фотографии' : 'Выбрать файл');
  document.querySelector('#remove-file').hidden = !chosenFiles.length && !rejected;
  document.querySelector('#item-error').textContent = rejected;
}
function selectFiles(candidates) {
  rejected = '';
  for (const candidate of candidates) {
    const ext = candidate.name.split('.').pop().toLowerCase();
    if (!Object.hasOwn(selection.types, ext) || (candidate.type && candidate.type !== selection.types[ext])) rejected = 'Выберите файл одного из указанных форматов.';
    else if (!candidate.size || candidate.size > 8 * 1024 * 1024) rejected = 'Выберите непустой файл до 8 МБ.';
  }
  chosenFiles = rejected ? [] : candidates;
  displayFile();
}
function openCheckout({kind, service, serviceId, rows, quantity = 1, previewFile = null}) {
  if (busy) return;
  const types = {...imageTypes};
  if (kind === 'gifts' || kind === 'copies') types.pdf = 'application/pdf';
  if (kind === 'gifts') delete types.webp;
  selection = {kind, service, serviceId, rows, quantity: Number(quantity), types};
  itemForm.reset();
  upload.multiple = kind === 'prints';
  upload.accept = Object.keys(types).map(ext => '.' + ext).join(',');
  document.querySelector('#file-rule').textContent = Object.keys(types).filter(k => k !== 'jpeg').join(', ').toUpperCase() + ' · до 8 МБ за файл.' + (upload.multiple ? ' Можно выбрать несколько снимков. Количество для каждого можно изменить в корзине.' : '');
  document.querySelector('#file-optional').textContent = ['prints','gifts'].includes(kind) ? '' : 'по желанию';
  selectFiles(previewFile ? [previewFile] : []);
  document.querySelector('#checkout-service').textContent = service;
  document.querySelector('#checkout-details').replaceChildren(...[...rows,['Количество',quantity]].flatMap(([k,v])=>[make('dt',k),make('dd',v)]));
  view(itemForm, 'Добавить позицию');
}
upload.addEventListener('change', () => { if (upload.files.length) selectFiles(Array.from(upload.files)); upload.value = ''; });
document.querySelector('#remove-file').onclick = () => { selectFiles([]); upload.focus(); };
function describe(item) {
  const parts = item.rows.map(([label,value]) => label + ': ' + value);
  if (item.note) parts.push(item.note);
  return parts.join(' · ');
}
function line(item, editable) {
  const li = document.createElement('li');
  li.append(make('strong', item.service));
  if (item.rows.length || item.note) li.append(make('p',describe(item)));
  if (item.file) li.append(make('small', 'Файл: ' + item.file.name));
  if (!editable) { li.append(make('small','Количество: ' + item.quantity)); return li; }
  const controls = document.createElement('div');
  controls.className = 'line-controls';
  const label = make('label','Количество ');
  const input = document.createElement('input');
  Object.assign(input,{type:'number',min:'1',max:'9999',step:'1',required:true,value:item.quantity});
  input.setAttribute('aria-label','Количество: ' + item.service);
  const remove = make('button','Убрать');
  remove.type = 'button'; remove.className = 'plain-button';
  input.onchange = async () => {
    if (!input.checkValidity()) { input.reportValidity(); input.value = item.quantity; return; }
    try {
      const next = Number(input.value);
      const cart = await cartStore.update(b => {
        const entry = b.items.find(e => e.id === item.id);
        if (entry) entry.quantity = next;
        b.pending = null;
      });
      item.quantity = next;
      showBadge(cart);
    } catch { input.value = item.quantity; cartError('Не удалось изменить количество.'); }
  };
  remove.onclick = async () => {
    try {
      const cart = await cartStore.update(b => { b.items = b.items.filter(e => e.id !== item.id); b.pending = null; });
      renderBasket(cart); heading.focus();
    } catch { cartError('Не удалось убрать позицию.'); }
  };
  label.append(input); controls.append(label,remove); li.append(controls);
  return li;
}
function cartError(text) { document.querySelector('#submit-error').textContent = text; }
function renderBasket(cart) {
  showBadge(cart); cartError('');
  document.querySelector('#empty-cart').hidden = cart.items.length > 0;
  checkout.hidden = cart.items.length === 0;
  document.querySelector('#cart-lines').replaceChildren(...cart.items.map(item => line(item,true)));
  if (cart.pending && !replyTo.value && !orderNote.value) {
    replyTo.value = cart.pending.contact; orderNote.value = cart.pending.note;
  }
}
async function openBasket() {
  if (busy) return;
  view(basketView, 'Ваша корзина');
  try { renderBasket(await cartStore.read()); }
  catch { checkout.hidden = true; cartError('Разрешите хранение данных сайта в браузере, чтобы открыть корзину.'); }
}
cartButton.onclick = openBasket;
itemForm.onsubmit = async event => {
  event.preventDefault();
  if (busy || !selection) return;
  if (!chosenFiles.length && ['gifts','prints'].includes(selection.kind)) rejected ||= 'Добавьте файл для печати.';
  if (rejected) { displayFile(); upload.focus(); return; }
  const {kind,service,serviceId,rows,quantity} = selection;
  const note = document.querySelector('#item-note').value.trim();
  const items = (chosenFiles.length ? chosenFiles : [null]).map(file => ({
    id:crypto.randomUUID(),kind,service,serviceId,rows,quantity,note,file
  }));
  busy = true;
  try {
    const cart = await cartStore.update(b => { b.items.push(...items); b.pending = null; });
    chosenFiles = []; selection = null;
    renderBasket(cart); view(basketView,items.length > 1 ? 'Фотографии в корзине' : 'Позиция в корзине');
  } catch (e) { document.querySelector('#item-error').textContent = e.message || 'Не удалось сохранить файл в корзине.'; }
  finally { busy = false; }
};
function closeOrder() { if (!busy) dialog.close(); }
dialog.querySelector('.dismiss').onclick = closeOrder;
dialog.addEventListener('cancel', e => { if (busy) e.preventDefault(); });
dialog.addEventListener('click', e => {
  const rect = dialog.getBoundingClientRect();
  if (e.target === dialog && (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom)) closeOrder();
});
document.querySelector('#receipt-back').onclick = closeOrder;
replyTo.oninput = () => replyTo.setCustomValidity('');
checkout.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
  const contact = replyTo.value.trim(), note = orderNote.value.trim();
  if ((live || contact) && !(/^\+?\d{7,15}$/.test(contact.replace(/[()\s-]/g,'')) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))) {
    replyTo.setCustomValidity('Укажите телефон или электронную почту.'); replyTo.reportValidity(); return;
  }
  busy = true; basketView.inert = true; cartError('');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 90000);
  const original = submitOrder.textContent;
  try {
    const cart = await cartStore.update(b => {
      if (!b.items.length) throw Error('Корзина пуста.');
      if (!b.pending || b.pending.contact !== contact || b.pending.note !== note) b.pending = {ticket:crypto.randomUUID(),contact,note};
    });
    let reference = '';
    if (live) {
      submitOrder.textContent = 'Отправляем…';
      const data = new FormData();
      for (const [k,v] of Object.entries(cart.pending)) data.set(k,v);
      data.set('items',JSON.stringify(cart.items.map(({kind,serviceId,quantity,rows,note,file},i) => {
        if (file) data.set('artwork_' + i,file,file.name);
        return {kind,serviceId,quantity,rows,note,attached:Boolean(file)};
      })));
      const response = await fetch(checkout.dataset.endpoint,{method:'POST',body:data,credentials:'omit',headers:{'X-Smile-Order':'1'},signal:controller.signal});
      const result = await response.json();
      if (!response.ok || !/^SM-\d+$/.test(result.reference)) throw Error(result.message || 'Не удалось подтвердить отправку.');
      reference = result.reference;
    }
    document.querySelector('#receipt-lines').replaceChildren(...cart.items.map(item=>line(item,false)));
    document.querySelector('#receipt-note').textContent = live ? 'Салон проверит файлы и свяжется с вами для согласования цены и оплаты.' : 'Это пример заказа. Салон его не получил. Файлы остались в вашем браузере.';
    if (live) {
      const sent = new Set(cart.items.map(item=>item.id));
      const updated = await cartStore.update(b => { b.items = b.items.filter(item=>!sent.has(item.id)); b.pending = null; });
      showBadge(updated); checkout.reset();
    }
    view(receipt,live ? 'Заказ ' + reference + ' принят' : 'Пример вашего заказа');
  } catch (e) { cartError(e instanceof TypeError || e instanceof SyntaxError || e.name === 'AbortError' ? 'Нет подтверждения отправки. Проверьте соединение и повторите попытку.' : e.message); }
  finally { busy = false; basketView.inert = false; submitOrder.textContent = original; clearTimeout(timeout); }
};
window.addEventListener('pageshow', () => {
  cartStore.read().then(cart => { showBadge(cart); if (dialog.open && !basketView.hidden) renderBasket(cart); }).catch(() => {});
});


const bench = document.querySelector('.workbench');
if (bench) {
  const doc = document.querySelector('#doc');
  const formats = {print:'Отпечатки', file:'Цифровой файл', both:'Отпечатки + файл'};
  function updateCard() {
    const mode = bench.querySelector('input[name="format"]:checked').value;
    bench.dataset.format = mode;
    document.querySelector('#result-document').textContent = doc.value;
    document.querySelector('#result-format').textContent = formats[mode];
    return [['Документ',doc.value],['Получение',formats[mode]]];
  }
  bench.addEventListener('change', updateCard);
  window.addEventListener('pageshow', updateCard);
  document.querySelector('#ask').addEventListener('click', event => {
    event.preventDefault();
    openCheckout({kind:'documents',service:document.querySelector('[data-document-title]').textContent,serviceId:'document',rows:updateCard()});
  });
  updateCard();
}
