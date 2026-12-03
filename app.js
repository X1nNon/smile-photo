const dialog = document.querySelector('#contact');
const itemForm = document.querySelector('#item-form');
const checkout = document.querySelector('#checkout-form');
const basketView = document.querySelector('#basket-view');
const editor = document.querySelector('#edit-print');
const receipt = document.querySelector('#receipt');
const heading = document.querySelector('#checkout-title');
const upload = document.querySelector('#design-file');
const replyTo = document.querySelector('#reply-to');
const orderNote = document.querySelector('#order-note');
const submitOrder = document.querySelector('#checkout-submit');
const cartButton = document.querySelector('#open-cart');
const mobileBar = document.querySelector('.mobile-order-bar');
const cartPicker = document.querySelector('#cart-picker');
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
  document.querySelector('#cart-count').textContent = cart.items.length;
  cartButton.setAttribute('aria-label','Корзина: '+positions(cart.items.length));
}
function announceCart(message) { document.querySelector('#cart-status').textContent = message; }
function cartError(message) { document.querySelector('#basket-error').textContent = message; }
function counts(cart) {
  const prints = cart.items.filter(x=>x.kind==='prints');
  return { photos:prints.length, copies:prints.reduce((n,x)=>n+x.quantity,0), other:cart.items.length-prints.length };
}
function summaryText(cart) {
  const count = counts(cart);
  return [count.copies ? pieces(count.copies) : '',count.other ? positions(count.other) : ''].filter(Boolean).join(' + ');
}
function totals(cart) {
  currentCart = cart; showBadge(cart);
  const n = counts(cart), rows = [];
  if (n.photos) rows.push(['Фотографии',n.photos],['Отпечатки',n.copies]);
  if (n.other) rows.push(['Другие позиции',n.other]);
  document.querySelector('#cart-totals').replaceChildren(...rows.flatMap(([k,v])=>[make('dt',k),make('dd',v)]));
  mobileBar.querySelector('strong').textContent = summaryText(cart);
}
function line(item) {
  const li = make('li','','photo-card');
  li.dataset.itemId=item.id;
  const name = item.file?.name || item.service;
  const picture = artwork(item);
  const remove = iconButton('trash','Удалить '+name,'image-remove');
  remove.onclick = async () => {
    try {
      const i = currentCart.items.findIndex(x=>x.id===item.id);
      const updated = await cartStore.update(b=>{b.items=b.items.filter(x=>x.id!==item.id);b.pending=null;});
      renderBasket(updated);
      const next = document.querySelectorAll('#cart-lines .image-remove');
      (next[Math.min(i,next.length-1)] || document.querySelector('#empty-cart .choose-photos')).focus();
      announceCart('Убрано: '+name);
    } catch { cartError('Не удалось убрать позицию. Попробуйте ещё раз.'); }
  };
  picture.append(remove);
  const info = make('div','','card-info');
  const label = make('strong',item.kind==='prints' ? name : item.service,'photo-name');
  label.title = name; info.append(label);
  if (item.kind === 'prints') {
    const [size,paper,orientation] = printParams(item);
    const settings = make('button','','photo-settings');
    settings.type='button'; settings.title='Изменить параметры: '+name;
    settings.setAttribute('aria-label',settings.title+' ('+[size,paper,orientation].filter(Boolean).join(', ')+')');
    settings.append(make('span',[size?.replace(' см',''),paper].filter(Boolean).join(' · ')),icon('adjust'));
    settings.onclick=()=>openEditor(item);
    info.append(settings);
  } else {
    if (item.file) info.append(make('small',name,'item-description'));
    if (item.rows.length) info.append(make('small',itemCaption(item),'item-description'));
  }
  if (item.note) info.append(make('small',item.note,'item-description'));
  const strip=make('div','','card-bottom'), stepper=make('div','','stepper');
  const unit = item.kind==='prints'?'Копии':'Кол-во';
  const input=make('input');
  Object.assign(input,{type:'number',min:1,max:9999,step:1,inputMode:'numeric',value:item.quantity});
  input.setAttribute('aria-label','Количество: '+name);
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
      item.quantity=value; totals(updated);
    } catch {input.value=item.quantity;reflect(item.quantity);cartError('Не удалось сохранить тираж.');}
  }
  less.onclick=()=>setQuantity(Number(input.value)-1);more.onclick=()=>setQuantity(Number(input.value)+1);
  input.onchange=()=>setQuantity(Number(input.value));
  stepper.append(less,input,more); strip.append(make('span',unit),stepper);
  info.append(strip); li.append(picture,info);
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
  totals(cart);cartError('');
  document.querySelector('#empty-cart').hidden = cart.items.length>0;
  document.querySelector('#cart-layout').hidden = !cart.items.length;
  mobileBar.hidden = basketView.hidden || !cart.items.length;
  document.querySelector('#cart-lines').replaceChildren(...cart.items.map(line));
  if (cart.pending && !replyTo.value && !orderNote.value) {
    replyTo.value=cart.pending.contact;orderNote.value=cart.pending.note;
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
async function addPrints(entries,rows=defaultPrintRows(),quantity=1,service=basketView.dataset.printsTitle) {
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
  editor.querySelector('.apply-all').hidden=counts(currentCart).photos<2;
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
for (const button of document.querySelectorAll('.choose-photos')) button.onclick=()=>cartPicker.click();
async function importCart(files) {
  if (!files.length || busy) return;
  busy=true;cartError('');
  const selectors=Array.from(document.querySelectorAll('.choose-photos'));
  selectors.forEach(b=>{b.disabled=true;});basketView.setAttribute('aria-busy','true');
  try {
    const progress = basketView.querySelector('.import-progress');
    progress.hidden = false;
    const {ready,warning} = await preparePhotos(files, message => { progress.textContent=message; });
    await addPrints(ready);
    if (warning) cartError(warning);
  } catch(e) {cartError(e.message);}
  finally {basketView.querySelector('.import-progress').hidden=true;busy=false;selectors.forEach(b=>{b.disabled=false;});basketView.removeAttribute('aria-busy');}
}
cartPicker.onchange=()=>{const files=Array.from(cartPicker.files);cartPicker.value='';importCart(files);};
basketView.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();basketView.classList.add('drag-over');}};
basketView.ondragleave=e=>{if(!basketView.contains(e.relatedTarget))basketView.classList.remove('drag-over');};
basketView.ondrop=e=>{e.preventDefault();basketView.classList.remove('drag-over');importCart(Array.from(e.dataTransfer.files));};

function openCheckout({kind,service,serviceId,rows,quantity=1}) {
  if(busy)return;
  selection={kind,service,serviceId,rows,quantity:Number(quantity)};
  itemForm.reset();chosenFile=null;
  upload.accept=kind==='gifts'?'.jpg,.jpeg,.png,.pdf':kind==='copies'?'.jpg,.jpeg,.png,.webp,.pdf':'.jpg,.jpeg,.png,.webp';
  document.querySelector('#attach-text').textContent='Выбрать файл';
  document.querySelector('#remove-file').hidden=true;
  document.querySelector('#picked-files').replaceChildren();
  document.querySelector('#file-rule').textContent=upload.accept.replaceAll('.','').replaceAll(',',', ').toUpperCase()+' · до 8 МБ';
  document.querySelector('#file-optional').textContent=kind==='gifts'?'':'по желанию';
  document.querySelector('#checkout-service').textContent=service;
  document.querySelector('#checkout-details').replaceChildren(...[...rows,['Количество',quantity]].flatMap(([k,v])=>[make('dt',k),make('dd',v)]));
  document.querySelector('#item-error').textContent='';view(itemForm,service);
}
function itemFile(file) {
  let message='';
  if(file && (!upload.accept.split(',').includes('.'+file.name.split('.').pop().toLowerCase()) || !file.size || file.size>8*1024*1024)) message='Проверьте формат и размер файла.';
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
  if(error.textContent || (!chosenFile && selection.kind==='gifts')) {error.textContent='Добавьте подходящий файл для печати.';upload.focus();return;}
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
    document.querySelector('.mini-reel').replaceChildren(...cart.items.slice(0,4).map(x=>artwork(x,'reel-frame')));
    document.querySelector('#review-summary').textContent=summaryText(cart);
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
replyTo.oninput=()=>replyTo.setCustomValidity('');
async function postOrder(url,body) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),90000);
  try {
    const response=await fetch(url,{method:'POST',body,credentials:'omit',headers:{'X-Smile-Order':'1'},signal:controller.signal});
    const result=await response.json();
    if(!response.ok)throw Error(result.message || 'Не удалось передать заказ.');
    return result;
  } finally {clearTimeout(timer);}
}
let uploadProgress = {ticket:null, next:0};
async function sendOrder(cart) {
  const data=new FormData(),uploadURL=checkout.dataset.uploadEndpoint;
  for(const [k,v] of Object.entries(cart.pending))data.set(k,v);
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
  data.set('items',JSON.stringify(cart.items.map(({kind,serviceId,quantity,rows,note,file})=>({kind,serviceId,quantity,rows,note,attached:Boolean(file)}))));
  submitOrder.textContent='Отправляем заказ…';
  let result;
  try { result=await postOrder(checkout.dataset.endpoint,data); }
  catch (e) { uploadProgress.next=0;throw e; }
  if(!/^SM-\d+$/.test(result.reference))throw Error('Не удалось подтвердить отправку.');
  return result.reference;
}
checkout.onsubmit=async event=>{
  event.preventDefault();if(busy)return;
  const contact=replyTo.value.trim(),note=orderNote.value.trim();
  if((live||contact) && !(/^\+?\d{7,15}$/.test(contact.replace(/[()\s-]/g,'')) || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact))){
    replyTo.setCustomValidity('Укажите телефон или электронную почту.');replyTo.reportValidity();return;
  }
  const original=submitOrder.textContent, error=document.querySelector('#submit-error');
  busy=true;checkout.inert=true;error.textContent='';
  try {
    const cart=await cartStore.update(b=>{
      if(!b.items.length)throw Error('Корзина пуста.');
      if(!b.pending || b.pending.contact!==contact || b.pending.note!==note)b.pending={ticket:crypto.randomUUID(),contact,note};
    });
    const reference=live?await sendOrder(cart):'';
    document.querySelector('#receipt-lines').replaceChildren(...cart.items.map(item=>{
      const li=make('li');li.append(artwork(item,'reel-frame'),make('span',item.file?.name || item.service),make('b',item.quantity+' шт.'));return li;
    }));
    document.querySelector('#receipt-note').textContent=live?'Салон свяжется с вами для согласования цены и оплаты.':'Состав заказа сохранён на этом устройстве.';
    if(live){
      const sent=new Set(cart.items.map(item=>item.id));
      const updated=await cartStore.update(b=>{b.items=b.items.filter(item=>!sent.has(item.id));b.pending=null;});showBadge(updated);checkout.reset();
    }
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
