const dialog = document.querySelector('#contact');
const itemForm = document.querySelector('#item-form');
const checkout = document.querySelector('#checkout-form');
const basketView = document.querySelector('#basket-view');
const minimumPrints = Number(basketView.dataset.documentMinimum);
const minimumSet = 'от ' + minimumPrints + ' фотографий';
const editor = document.querySelector('#edit-print');
const receipt = document.querySelector('#receipt');
const heading = document.querySelector('#checkout-title');
const upload = document.querySelector('#design-file');
const customerName = checkout.elements.customer_name;
const customerEmail = checkout.elements.email;
const customerPhone = checkout.elements.phone;
const orderNote = document.querySelector('#order-note');
const submitOrder = document.querySelector('#checkout-submit');
const orderConsent = document.querySelector('#order-consent');
const cartButton = document.querySelector('#open-cart');
const mobileBar = document.querySelector('.mobile-order-bar');
const live = Boolean(checkout.dataset.endpoint);
let currentCart = {items:[]}, selection, chosenFile, editing, busy = false;

function view(panel,title) {
  for (const el of [itemForm,basketView,editor,checkout,receipt]) el.hidden = el !== panel;
  dialog.dataset.panel = panel.id;
  heading.textContent = title;
  mobileBar.hidden = panel !== basketView || !currentCart.items.length;
  if (!dialog.open) dialog.showModal();
  document.querySelector('#basket-body').scrollTop = 0;
  heading.focus({preventScroll:true});
}
function showBadge(cart) {
  currentCart = cart;
  window.dispatchEvent(new Event('smile-cart-updated'));
  document.querySelector('#cart-count').textContent = cart.items.length;
  cartButton.setAttribute('aria-label','Корзина: '+positions(cart.items.length));
}
function announceCart(message) { document.querySelector('#cart-status').textContent = message; }
function cartError(message) { document.querySelector('#basket-error').textContent = message; }
function lineEstimate(price,item) {
  if (!price) return confirmPrice;
  if (item.kind === 'cards') return quoteAmount(price) + ' за тираж';
  if (item.kind === 'retouch') return quoteAmount(price) + (price.estimate ? ' · Уточним после просмотра фото' : ' за фото');
  const unit = quantityUnit(item).label === 'Комплекты' ? 'компл.' : 'шт.';
  return rubles(price.total) + ' · ' + rubles(price.unit) + ' / ' + unit;
}
function orderTotals(cart) {
  const groups = new Map();
  for (const item of cart.items) {
    const unit = quantityUnit(item);
    const key = item.kind + '/' + item.serviceId + '/' + unit.label;
    if (!groups.has(key)) groups.set(key,{name:item.service, count:0, format:unit.format});
    groups.get(key).count += item.quantity;
  }
  return Array.from(groups.values(), group => [group.name, group.format(group.count)]);
}
function totals(cart) {
  currentCart = cart; showBadge(cart);
  const rows = orderTotals(cart);
  document.querySelector('#cart-totals').replaceChildren(...rows.flatMap(([label,value])=>[make('dt',label),make('dd',value)]));
  const prices = priceOrder(cart.items);
  const estimate = estimateLabel(prices);
  document.querySelector('#basket-price').textContent = estimate;
  mobileBar.querySelector('strong').textContent = estimate;
  return prices;
}
function line(item,price) {
  const isPrint = item.kind === 'prints';
  const isDocument = item.kind === 'documents';
  const details = Object.fromEntries(item.rows);
  const li = make('li','',isPrint ? 'photo-card' : 'service-card');
  li.dataset.itemId=item.id;
  const name = (isDocument && details['Документ']) || (isPrint && item.file?.name) || item.service;
  const picture = artwork(item);
  const remove = iconButton('trash','Удалить '+name,'image-remove');
  remove.onclick = async () => {
    try {
      const i = Array.from(document.querySelectorAll('#cart-lines .image-remove')).indexOf(remove);
      const updated = await cartStore.update(b=>{b.items=b.items.filter(x=>x.id!==item.id);b.pending=null;});
      renderBasket(updated);
      const next = document.querySelectorAll('#cart-lines .image-remove');
      (next[Math.min(i,next.length-1)] || document.querySelector('#empty-cart .browse-services')).focus();
      announceCart('Убрано: '+name);
    } catch { cartError('Не удалось убрать позицию. Попробуйте ещё раз.'); }
  };
  const info = make('div','','card-info');
  if (isDocument) info.append(make('span',item.service,'service-category'));
  const label = make('strong',name,'photo-name');
  label.title = name; info.append(label);
  if (isPrint) {
    const [size,paper,orientation] = printParams(item);
    const settings = make('button','','photo-settings');
    settings.type='button'; settings.title='Изменить параметры: '+name;
    settings.setAttribute('aria-label',settings.title+' ('+[size,paper,orientation].filter(Boolean).join(', ')+')');
    settings.append(make('span',[size?.replace(' см',''),paper].filter(Boolean).join(' · ')),icon('adjust'));
    settings.onclick=()=>openEditor(item);
    info.append(settings);
  } else {
    const description = isDocument
      ? details['Получение']
      : item.rows.map(([key,value])=>key + ': ' + value).join(' · ');
    if (description) info.append(make('span',description,'service-format'));
    if (isDocument && quantityUnit(item).label === 'Комплекты') {
      info.append(make('small','В комплекте: ' + (details['В одном комплекте'] || minimumSet),'item-description'));
    }
    if (item.file) info.append(make('small',item.file.name,'item-filename'));
  }
  info.append(make('small',lineEstimate(price,item),'line-price'));
  if (item.note) info.append(make('small',item.note,'item-description'));
  // A line represents a complete print run or one particular photograph.
  if (item.kind === 'cards' || item.kind === 'retouch') {
    li.classList.add('single-service');
    li.append(picture,info,remove);
    return li;
  }
  const strip=make('div','','card-bottom'), stepper=make('div','','stepper');
  const unit = quantityUnit(item).label;
  const input=make('input');
  Object.assign(input,{type:'number',min:1,max:9999,step:1,inputMode:'numeric',value:item.quantity});
  input.setAttribute('aria-label',unit + ': '+name);
  const less=iconButton('minus','Уменьшить количество: '+name,'step-button');
  const more=iconButton('plus','Увеличить количество: '+name,'step-button');
  const reflect = value => { less.disabled=value<=1; more.disabled=value>=9999; };
  reflect(item.quantity);
  async function setQuantity(value) {
    if (!Number.isInteger(value) || value<1 || value>9999) {input.value=item.quantity;reflect(item.quantity);return;}
    input.value=value; reflect(value);
    try {
      const updated=await cartStore.update(b=>{
        const entry=b.items.find(x=>x.id===item.id);
        if (entry) entry.quantity=value;
        b.pending=null;
      });
      item.quantity=value;
      const prices=totals(updated);
      updated.items.forEach((entry,i)=>{
        const amount=document.querySelector('[data-item-id="'+CSS.escape(entry.id)+'"] .line-price');
        if (amount) amount.textContent=lineEstimate(prices[i],entry);
      });
    } catch {input.value=item.quantity;reflect(item.quantity);cartError('Не удалось сохранить тираж.');}
  }
  less.onclick=()=>setQuantity(Number(input.value)-1);more.onclick=()=>setQuantity(Number(input.value)+1);
  input.onchange=()=>setQuantity(Number(input.value));
  stepper.append(less,input,more); strip.append(make('span',unit),stepper);
  if (isPrint) { picture.append(remove); info.append(strip); li.append(picture,info); }
  else li.append(picture,info,strip,remove);
  return li;
}
function returnToPhoto(id) {
  const card = document.querySelector('#cart-lines [data-item-id="' + CSS.escape(id) + '"]');
  const control = card?.querySelector('.photo-settings') || card?.querySelector('input');
  if (control) {
    control.focus({preventScroll:true});
    card.scrollIntoView({block:'nearest'});
  }
}
function renderBasket(cart) {
  const prices = new Map(totals(cart).map((price,i)=>[cart.items[i].id,price]));cartError('');
  document.querySelector('#empty-cart').hidden = cart.items.length>0;
  document.querySelector('#cart-layout').hidden = !cart.items.length;
  mobileBar.hidden = basketView.hidden || !cart.items.length;
  for (const [id,isPhoto] of [['photo-group',true],['service-group',false]]) {
    const group = document.getElementById(id);
    const items = cart.items.filter(item => (item.kind === 'prints') === isPhoto);
    group.hidden = !items.length;
    group.querySelector('.group-count').textContent = isPhoto ? photos(items.length) : positions(items.length);
    group.querySelector('ul').replaceChildren(...items.map(item=>line(item,prices.get(item.id))));
  }
  if (cart.pending && !customerName.value && !customerEmail.value && !customerPhone.value && !orderNote.value) {
    const legacyContact = cart.pending.contact || '';
    customerName.value = cart.pending.customer_name || '';
    customerEmail.value = cart.pending.email ?? (legacyContact.includes('@') ? legacyContact : '');
    customerPhone.value = formatOrderPhone(cart.pending.phone ?? (legacyContact.includes('@') ? '' : legacyContact));
    orderNote.value = cart.pending.note;
  }
}
async function openBasket() {
  if (busy) return;
  view(basketView,'Ваша корзина');
  try { renderBasket(await cartStore.read()); }
  catch {cartError('Разрешите хранение данных сайта в браузере, чтобы открыть корзину.');}
}
cartButton.onclick=openBasket;
async function putItems(items) {
  const cart = await cartStore.update(b=>{b.items.push(...items);b.pending=null;});
  renderBasket(cart);view(basketView,'Ваша корзина');
  if (cart.items.length > items.length) returnToPhoto(items[0].id);
  announceCart('Добавлено: '+positions(items.length));
}
async function addPrints(entries,rows,quantity,service) {
  await putItems(entries.map(({file,thumb})=>({id:crypto.randomUUID(),kind:'prints',service,serviceId:'prints',
    rows,quantity:Number(quantity),file,thumb,note:''})));
}
function openEditor(item) {
  editing=item;
  const [size,paper,orientation]=printParams(item);
  editor.reset();
  editor.elements.namedItem('edit-size').value=size || photoFormats[0];
  editor.elements.paper.value=paper || 'Матовая';
  editor.elements.orientation.value=orientation || 'По снимку';
  editor.querySelector('.apply-all').hidden=currentCart.items.filter(item=>item.kind==='prints').length<2;
  editor.querySelector('.edit-preview').replaceChildren(artwork(item,'editor-art'));
  editor.querySelector('.edit-name').textContent=item.file.name;
  editor.querySelector('.field-error').textContent='';
  view(editor,'Параметры печати');
}
editor.onsubmit=async event=>{
  event.preventDefault();if (!editing || busy) return;
  const all=editor.elements.all.checked;
  const rows=[['Размер',editor.elements.namedItem('edit-size').value],['Бумага',editor.elements.paper.value],['Ориентация',editor.elements.orientation.value]];
  try {
    const cart=await cartStore.update(b=>{
      for(const item of b.items) if(item.kind==='prints' && (all || item.id===editing.id)) item.rows=rows;
      b.pending=null;
    });
    renderBasket(cart);view(basketView,'Ваша корзина');returnToPhoto(editing.id);announceCart('Параметры сохранены.');
  } catch {editor.querySelector('.field-error').textContent='Не удалось сохранить параметры.';}
};
for (const button of document.querySelectorAll('.back-basket')) button.onclick=async()=>{
  const id=editor.contains(button) ? editing?.id : null;
  await openBasket();
  if (id) returnToPhoto(id);
};
for (const link of dialog.querySelectorAll('.browse-services')) link.addEventListener('click', () => dialog.close());

function openCheckout({kind,service,serviceId,rows,quantity=1,sample}) {
  if(busy)return;
  selection={kind,service,serviceId,rows,quantity:Number(quantity)};
  itemForm.reset();
  upload.accept=['gifts','cards'].includes(kind)?'.jpg,.jpeg,.png,.pdf':kind==='copies'?'.jpg,.jpeg,.png,.webp,.pdf':'.jpg,.jpeg,.png,.webp';
  itemFile(null);
  const fields=Object.fromEntries(rows);
  const inPerson=kind==='retouch' && fields['Оригинал']==='Принесу в салон';
  if (inPerson) selection.sample=sample;
  const design=kind==='cards' && !requiresArtwork(selection);
  document.querySelector('#file-field').hidden=inPerson;
  document.querySelector('#item-note').placeholder=kind==='cards'
    ? (design?'Имя, компания и контакты для визитки':'Например, лицевая сторона на первом листе')
    : kind==='retouch'?'Что изменить или сохранить на снимке?':'Например, рисунок по центру';
  document.querySelector('#file-rule').textContent=upload.accept.replaceAll('.','').replaceAll(',',', ').toUpperCase()+' · до 8 МБ';
  document.querySelector('#file-label').textContent=design?'Логотип или пример':({documents:'Фотография',retouch:'Фотография',copies:'Документ'})[kind] || 'Макет';
  document.querySelector('#file-optional').textContent=requiresArtwork(selection)?'':'по желанию';
  document.querySelector('#checkout-service').textContent=service;
  const summary=['cards','retouch'].includes(kind)
    ? ['Стоимость',lineEstimate(priceOrder([selection])[0],selection)]
    : [quantityUnit(selection).label,quantity];
  document.querySelector('#checkout-details').replaceChildren(...[...rows,summary].flatMap(([k,v])=>[make('dt',k),make('dd',v)]));
  view(itemForm,service);
}
function requiresArtwork(item) {
  if (item.kind === 'cards') return Object.fromEntries(item.rows)['Макет'] === 'Готовый макет';
  if (item.kind === 'retouch') return Object.fromEntries(item.rows)['Оригинал'] === 'Файл';
  return item.kind === 'gifts' || (item.kind === 'documents' && Object.fromEntries(item.rows)['Получение'] === 'Печать своего фото');
}
function attachmentError(file, accept) {
  if (!file) return '';
  const extension = '.' + file.name.split('.').pop().toLowerCase();
  return !accept.split(',').includes(extension) || !file.size || file.size > 8*1024*1024
    ? 'Проверьте формат и размер файла.' : '';
}
function itemFile(file) {
  const message = attachmentError(file, upload.accept);
  chosenFile=message?null:file;
  document.querySelector('#item-error').textContent=message;
  document.querySelector('#attach-text').textContent=chosenFile?chosenFile.name:'Выбрать файл';
  document.querySelector('#picked-files').replaceChildren(...(chosenFile?[artwork({file:chosenFile},'item-preview')]:[]));
  document.querySelector('#remove-file').hidden=!file;
}
upload.onchange=()=>{if(upload.files.length)itemFile(upload.files[0]);upload.value='';};
document.querySelector('#remove-file').onclick=()=>itemFile(null);
itemForm.onsubmit=async event=>{
  event.preventDefault();if(!selection || busy)return;
  const error=document.querySelector('#item-error');
  if(error.textContent || (!chosenFile && requiresArtwork(selection))) {error.textContent='Прикрепите файл подходящего формата.';upload.focus();return;}
  busy=true;
  try {
    const item={...selection,id:crypto.randomUUID(),file:chosenFile,note:document.querySelector('#item-note').value.trim()};
    if(item.file && /\.(png|jpe?g|webp)$/i.test(item.file.name)) item.thumb=await thumbnail(item.file);
    await putItems([item]);selection=null;chosenFile=null;
  } catch(e){error.textContent=e.message || 'Не удалось добавить позицию.';}
  finally {busy=false;}
};
for(const button of document.querySelectorAll('.checkout-next')) button.onclick=async()=>{
  if(busy)return;
  try {
    const cart=await cartStore.read();if(!cart.items.length)return openBasket();
    // Let a pending request retrieve its receipt if the server already accepted it.
    if (!cart.pending) {
      for (const item of cart.items) {
        if (item.kind !== 'documents') continue;
        const pack = tariffFor(item)?.pack;
        if (pack && !tariffBook.document.steps.includes(pack)) {
          cartError('Комплект из ' + pack + ' фото больше недоступен. Удалите его из корзины и выберите новый.');
          document.querySelector('#basket-body').scrollTop = 0;
          return;
        }
      }
    }
    document.querySelector('.mini-reel').replaceChildren(...cart.items.slice(0,4).map(x=>artwork(x,'reel-frame')));
    document.querySelector('#review-summary').textContent=orderTotals(cart).map(([label,value])=>label+' · '+value).concat(estimateLabel(priceOrder(cart.items))).join('\n');
    orderConsent.checked=false;
    document.querySelector('#submit-error').textContent='';view(checkout,'Оформление заказа');
  } catch {cartError('Не удалось открыть заказ.');}
};
function closeOrder(){if(!busy)dialog.close();}
dialog.addEventListener('close', () => {
  if(location.hash === '#cart') history.replaceState(history.state,'',location.pathname+location.search);
});
window.addEventListener('hashchange', () => { if(location.hash === '#cart') openBasket(); });
if (location.hash === '#cart') openBasket();
dialog.querySelector('.dismiss').onclick=closeOrder;
dialog.addEventListener('cancel',e=>{if(busy)e.preventDefault();});
dialog.onclick=e=>{
  const r=dialog.getBoundingClientRect();
  if(e.target===dialog && (e.clientX<r.left || e.clientX>r.right || e.clientY<r.top || e.clientY>r.bottom))closeOrder();
};
document.querySelector('#receipt-back').onclick=closeOrder;
for (const field of [customerName,customerEmail]) field.oninput=()=>field.setCustomValidity('');

function formatOrderPhone(value) {
  const raw = value.trim();
  if (!raw || raw === '+') return raw;
  if (!/^\+?[\d\s()-]+$/.test(raw) || (raw.startsWith('+') && !raw.startsWith('+7'))) return raw;
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  const hasPrefix = raw.startsWith('+7') || (digits.length !== 10 && /^[78]/.test(digits));
  const local = hasPrefix ? digits.slice(1) : digits;
  if (local.length > 10) return raw;
  let formatted = '+7';
  if (local.length) formatted += ' (' + local.slice(0, 3);
  if (local.length >= 4) formatted += ') ' + local.slice(3, 6);
  if (local.length >= 7) formatted += '-' + local.slice(6, 8);
  if (local.length >= 9) formatted += '-' + local.slice(8);
  return formatted;
}
customerPhone.addEventListener('input', () => {
  customerPhone.setCustomValidity('');
  const raw = customerPhone.value, formatted = formatOrderPhone(raw);
  if (raw === formatted) return;
  // Count digits from the right so edits in the middle stay beside the same digit.
  const digitsAfter = raw.slice(customerPhone.selectionStart).replace(/\D/g, '').length;
  customerPhone.value = formatted;
  let caret = formatted.length, remaining = digitsAfter;
  while (remaining && caret > 0) {
    if (/\d/.test(formatted[--caret])) remaining--;
  }
  customerPhone.setSelectionRange(caret, caret);
});
customerPhone.addEventListener('beforeinput', event => {
  const {value, selectionStart: start, selectionEnd: end} = customerPhone;
  if (start !== end) return;
  // Delete the adjacent digit when the caret is next to a mask separator.
  if (event.inputType === 'deleteContentBackward') {
    const match = value.slice(0, start).match(/\d[ ()-]+$/);
    if (match) customerPhone.setSelectionRange(start - match[0].length, start);
  } else if (event.inputType === 'deleteContentForward') {
    const match = value.slice(start).match(/^[ ()-]+\d/);
    if (match) customerPhone.setSelectionRange(start, start + match[0].length);
  }
});
async function postOrder(url,body) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),90000);
  try {
    body.set('consent',orderConsent.value);
    const response=await fetch(url,{method:'POST',body,credentials:'omit',headers:{'X-Smile-Order':'1'},signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.message || 'Не удалось передать заказ.');
    return result;
  } finally {clearTimeout(timer);}
}
let uploadProgress = {ticket:null, next:0};
async function sendOrder(cart) {
  const data=new FormData(),uploadURL=checkout.dataset.uploadEndpoint;
  for(const key of ['ticket','customer_name','email','phone','note'])data.set(key,cart.pending[key]);
  if (uploadProgress.ticket !== cart.pending.ticket) uploadProgress={ticket:cart.pending.ticket,next:0};
  const files=cart.items.filter(x=>x.file).length;
  let uploaded=0;
  for(const [i,item] of cart.items.entries()) {
    if(!item.file)continue;
    if(uploadURL) {
      submitOrder.textContent='Передаём файл '+(++uploaded)+' из '+files+'…';
      if (i < uploadProgress.next) continue;
      const part=new FormData();
      part.set('ticket',cart.pending.ticket);part.set('line',i);part.set('kind',item.kind);part.set('artwork',item.file,item.file.name);
      const response=await postOrder(uploadURL,part);
      if (response.received !== true) throw Error('Не удалось подтвердить загрузку файла.');
      uploadProgress.next=i+1;
    } else data.set('artwork_'+i,item.file,item.file.name);
  }
  data.set('items',JSON.stringify(cart.items.map(({kind,serviceId,quantity,rows,note,file},i)=>({kind,serviceId,quantity,rows:cart.pending.quotes ? [...rows,['Расчёт на сайте',cart.pending.quotes[i]]] : rows,note,attached:Boolean(file)}))));
  submitOrder.textContent='Отправляем заказ…';
  let result;
  try { result=await postOrder(checkout.dataset.endpoint,data); }
  catch (e) { uploadProgress.next=0;throw e; }
  if(!/^SM-\d+$/.test(result.reference))throw Error('Не удалось подтвердить отправку.');
  return result.reference;
}
checkout.onsubmit=async event=>{
  event.preventDefault();if(busy)return;
  if (!orderConsent.reportValidity()) return;
  const name=customerName.value.trim(), email=customerEmail.value.trim(), phone=formatOrderPhone(customerPhone.value), note=orderNote.value.trim();
  customerName.setCustomValidity(name ? '' : 'Укажите имя.');
  customerEmail.setCustomValidity(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? '' : 'Укажите адрес электронной почты.');
  customerPhone.setCustomValidity(/^\+7 \(\d{3}\) \d{3}-\d{2}-\d{2}$/.test(phone) ? '' : 'Введите полный номер телефона, например +7 (999) 123-45-67.');
  if (!checkout.reportValidity()) return;
  const original=submitOrder.textContent, error=document.querySelector('#submit-error');
  busy=true;checkout.inert=true;error.textContent='';
  try {
    const cart=await cartStore.update(b=>{
      if(!b.items.length)throw Error('Корзина пуста.');
      if(!b.pending || b.pending.customer_name!==name || b.pending.email!==email || b.pending.phone!==phone || b.pending.note!==note){
        for (const item of b.items) {
          if (item.kind !== 'documents') continue;
          const details = Object.fromEntries(item.rows);
          if (quantityUnit(item).label === 'Комплекты' && !details['В одном комплекте']) {
            item.rows.push(['В одном комплекте',minimumSet]);
          }
        }
        const quotes=priceOrder(b.items).map((price,i)=>['cards','retouch'].includes(b.items[i].kind)
          ? lineEstimate(price,b.items[i])
          : price ? rubles(price.total)+' ('+rubles(price.unit)+' за единицу)' : confirmPrice);
        b.pending={ticket:crypto.randomUUID(),customer_name:name,email,phone,note,quotes};
      }
    });
    const reference=live?await sendOrder(cart):'';
    document.querySelector('#receipt-lines').replaceChildren(...cart.items.map(item=>{
      const li=make('li');
      const name = item.kind === 'documents' ? Object.fromEntries(item.rows)['Документ'] || item.service : item.file?.name || item.service;
      li.append(artwork(item,'reel-frame'),make('span',name),make('b',quantityUnit(item).format(item.quantity)));return li;
    }));
    document.querySelector('#receipt-note').textContent=live?'Салон свяжется с вами для согласования цены и оплаты.':'Состав заказа сохранён на этом устройстве.';
    if(live){
      const sent=new Set(cart.items.map(item=>item.id));
      const updated=await cartStore.update(b=>{b.items=b.items.filter(item=>!sent.has(item.id));b.pending=null;});showBadge(updated);checkout.reset();
    }
    orderConsent.checked=false;
    view(receipt,live?'Заказ '+reference+' принят':'Заказ сохранён');
  } catch(e){error.textContent=e instanceof TypeError || e instanceof SyntaxError || e.name==='AbortError'?'Нет подтверждения. Проверьте соединение и повторите попытку.':e.message;}
  finally{busy=false;checkout.inert=false;submitOrder.textContent=original;}
};
window.addEventListener('pageshow',()=>cartStore.read().then(cart=>{
  showBadge(cart);if(dialog.open && !basketView.hidden)renderBasket(cart);
}).catch(()=>{}));

const bench = document.querySelector('.workbench');
if (bench) {
  const doc = document.querySelector('#doc');
  const stage = bench.querySelector('.stage');
  const formats = {print:'Отпечатки', file:'Цифровой файл', both:'Отпечатки + файл', own:'Печать своего фото'};
  function updateCard() {
    const mode = bench.querySelector('input[name="format"]:checked').value;
    bench.dataset.format = mode;
    if (stage.dataset.document !== doc.value) {
      const sample = documentSamples.get(doc.value) || {portrait:'portrait.webp'};
      stage.dataset.document = doc.value;
      stage.dataset.sample = sample.key || (sample.size ? 'size' : 'generic');
      for (const img of stage.querySelectorAll('.sample-portrait img,.digital img')) img.src = sampleAssets + sample.portrait;
      const cover = stage.querySelector('.document-art');
      cover.hidden = !sample.key;
      if (sample.key) cover.src = sampleAssets + 'documents/' + sample.key + '-scene.webp';
      const label = stage.querySelector('.size-note');
      label.hidden = !sample.size;
      if (sample.size) {
        const [width,height] = sample.size;
        stage.style.setProperty('--photo-ratio', width + ' / ' + height);
        stage.style.setProperty('--print-width', (24 + width / 9) + '%');
        label.querySelector('strong').textContent = width + ' × ' + height;
      }
    }
    document.querySelector('#result-document').textContent = doc.value;
    document.querySelector('#result-format').textContent = formats[mode];
    const rows = [['Документ',doc.value],['Получение',formats[mode]]];
    const pack = document.querySelector('#document-pack');
    const rates = tariffBook.document.variants[doc.value] || [];
    for (const option of pack.options) option.disabled = option.index >= rates.length;
    if (rates.length && pack.selectedOptions[0]?.disabled) pack.selectedIndex = 0;
    const withPack = mode === 'print' || mode === 'both';
    document.querySelector('#pack-field').hidden = !withPack || rates.length < 2;
    const count = rates.length ? Number(pack.value) : Number(doc.selectedOptions[0].dataset[mode]);
    let description = 'Вы получите цифровой файл без бумажных отпечатков.';
    if (mode === 'own') description = 'Напечатаем ваше готовое фото на документы без съёмки. Прикрепите снимок при оформлении.';
    if (withPack) {
      const contents = Number.isInteger(count) && count >= minimumPrints ? pieces(count) : minimumSet;
      rows.push(['В одном комплекте',contents]);
      description = 'В комплекте ' + contents + (mode === 'both' ? ' и цифровой файл.' : '.');
    }
    document.querySelector('#document-includes').textContent = description;
    const price = priceOrder([{serviceId:'document',quantity:1,rows}])[0];
    document.querySelector('#item-price').textContent = price ? rubles(price.unit) : confirmPrice;
    const notes = {file:'За электронный файл.', own:'Печать без фотографирования.', print:'За один комплект.',
      both:'Включая ' + rubles(tariffBook.document.extras['Файл к комплекту']) + ' за цифровой файл.'};
    document.querySelector('#quote-note').textContent = price ? notes[mode] : 'Стоимость согласует салон.';
    return rows;
  }
  bench.addEventListener('change', updateCard);
  window.addEventListener('pageshow', updateCard);
  document.querySelector('#ask').addEventListener('click', event => {
    event.preventDefault();
    openCheckout({kind:'documents',service:document.querySelector('[data-document-title]').textContent,serviceId:'document',rows:updateCard()});
  });
  updateCard();
}
