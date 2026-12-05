const order = document.querySelector('#order');
const product = document.querySelector('#item');
const quantity = document.querySelector('#quantity');
const documentFile = document.querySelector('#a4-file');
if (documentFile) {
  const clearFile = document.querySelector('#clear-a4-file');
  function resetDocument() {
    documentFile.value = '';
    documentFile.setCustomValidity('');
    clearFile.hidden = true;
  }
  clearFile.onclick = () => { resetDocument(); documentFile.focus(); };
  documentFile.onchange = () => {
    documentFile.setCustomValidity(attachmentError(documentFile.files[0], documentFile.accept));
    clearFile.hidden = !documentFile.files.length;
    if (!documentFile.validity.valid) documentFile.reportValidity();
  };
  window.addEventListener('smile-item-added', event => {
    if (event.detail === 'copy') resetDocument();
  });
}
let selectedPhotos = 0;
function serviceRows() {
  return Array.from(order.querySelectorAll('.item-options:not([hidden]) [data-param]'),field => [field.dataset.param,field.value]);
}
function printRows() {
  return [['Размер',size()+' см'],['Бумага',document.querySelector('#paper').value],['Ориентация',document.querySelector('#orientation').selectedOptions[0].text]];
}
function updateQuote() {
  const isPrint = order.dataset.kind === 'prints';
  if (!isPrint && !product) return;
  const item = {
    serviceId:isPrint ? 'prints' : product.value,
    rows:isPrint ? printRows() : serviceRows(),
    quantity:Number(quantity.value) * (isPrint ? Math.max(1,selectedPhotos) : 1)
  };
  const spec = tariffFor(item);
  const price = quantity.validity.valid ? priceOrder([...currentCart.items,item]).pop() : null;
  document.querySelector('#item-price').textContent = price ? rubles(price.total) : confirmPrice;
  const note = document.querySelector('#quote-note');
  const count = item.serviceId === 'binding' ? plural(item.quantity,'брошюра','брошюры','брошюр') : item.quantity + ' шт.';
  note.textContent = price ? count + ' × ' + rubles(price.unit) :
    spec?.tariff.cap ? 'Тираж свыше ' + spec.tariff.cap + ' шт. салон рассчитает отдельно.' :
    product?.selectedOptions[0].dataset.price || 'Стоимость уточнит салон.';
  if (!quantity.validity.valid) note.textContent = 'Введите количество от 1 до 9999.';
  const guide = document.querySelector('#tier-guide');
  guide.hidden = !spec || spec.tariff.steps.length < 2;
  if (guide.hidden) return;
  guide.querySelector('dl').replaceChildren(...spec.tariff.steps.flatMap((start,index,steps) => {
    const end = steps[index+1] ? steps[index+1]-1 : spec.tariff.cap;
    const label = end ? start+'–'+end+' шт.' : 'От '+start+' шт.';
    return [make('dt',label),make('dd',rubles(spec.rates[index] + spec.extra)+' / шт.')];
  }));
}
const size = () => order.elements.namedItem('size').value;
function updatePrintPreview() {
  const dimensions = size(), frame=document.querySelector('#print-frame');
  const [short,long] = dimensions.split(' × ').map(Number);
  const tall=document.querySelector('#orientation').value==='tall';
  const [width,height]=tall?[short,long]:[long,short];
  frame.style.setProperty('--print-ratio',width/height);
  frame.querySelector('.measure-x').textContent=width+' см';
  frame.querySelector('.measure-y').textContent=height+' см';
  document.querySelector('#sample-size').textContent=dimensions+' см';
  document.querySelector('#sample-paper').textContent=document.querySelector('#paper').value+' бумага';
}
const copyPhotoAlts = new Map([
  ['copy', 'Принтер с распечатанным листом А4'],
  ['laminate', 'Отпечатки в прозрачной плёнке для ламинирования'],
  ['scan', 'Планшетный сканер с открытой крышкой'],
  ['binding', 'Брошюра с синей обложкой на металлической пружине']
]);
function updateService(){
  const option=product.selectedOptions[0];
  for(const group of order.closest('.product-editor').querySelectorAll('[data-for-service]'))group.hidden=group.dataset.forService!==option.dataset.id;
  if (documentFile) {
    const isCopy = option.value === 'copy';
    documentFile.disabled = !isCopy;
    const preview = document.querySelector('.copy-preview');
    const image = preview.querySelector('img');
    const alt = copyPhotoAlts.get(option.value);
    image.src = sampleAssets + (alt ? option.value + '-service.webp' : 'hero-640.webp');
    image.alt = alt || 'Фотоотпечатки и фирменный конверт Smile';
    preview.querySelector('strong').textContent = option.text;
    preview.querySelector('figcaption span').hidden = !isCopy;
    order.querySelector('label[for="quantity"]').textContent = option.value === 'binding' ? 'Количество брошюр' : 'Количество листов или экземпляров';
  }
  document.querySelector('#item-detail').textContent=option.dataset.detail;
  updateQuote();
  if (order.dataset.kind === 'gifts') {
    const sample=giftSamples.get(option.dataset.id) || giftCollection;
    const picture=document.querySelector('.gift-example');
    picture.src=sampleAssets+sample.image;
    picture.alt=sample.alt;
    document.querySelector('#gift-caption').textContent=sample.caption;
    for (const notes of document.querySelectorAll('[data-gift-notes]')) notes.hidden=notes.dataset.giftNotes!==option.value;
  }
}
if(product){
  const index=new URLSearchParams(location.search).get('service');
  if(index!==null && Array.from(product.options).some(option=>option.value===index))product.value=index;
  if(/^\d+$/.test(index||'') && product.options[Number(index)])product.selectedIndex=Number(index);
  updateService();product.onchange=updateService;
  order.onsubmit=event=>{
    event.preventDefault();openCheckout({kind:order.dataset.kind,service:product.selectedOptions[0].text,serviceId:product.selectedOptions[0].dataset.id,quantity:quantity.value,
      rows:serviceRows(), initialFile:product.value === 'copy' ? documentFile?.files[0] : null});
  };
}
if(order.dataset.kind==='prints'){
  order.addEventListener('change',updatePrintPreview);updatePrintPreview();
  const picker=document.querySelector('#local-photo'),reset=document.querySelector('#reset-photo');
  const more=order.querySelector('#more-photos'),tools=order.querySelector('.file-tools');
  const strip=document.querySelector('#print-strip'),photo=document.querySelector('#sample-photo');
  const original=photo.getAttribute('src'),message=document.querySelector('#file-status');
  const add=order.querySelector('button[type="submit"]');
  let entries=[],active=null,previewURL;
  function preview(entry) {
    active=entry;
    if(previewURL)URL.revokeObjectURL(previewURL);
    previewURL=entry ? URL.createObjectURL(entry.file) : null;
    photo.src=previewURL || original;
    photo.alt=entry ? 'Предпросмотр: '+entry.file.name : 'Предпросмотр фотографии на бумаге';
    Array.from(strip.children).forEach((node,i)=>node.querySelector('.pick-thumb').setAttribute('aria-pressed',String(entries[i]===entry)));
  }
  function draw(){
    strip.replaceChildren(...entries.map(entry=>{
      const tile=make('div','','strip-tile');
      const see=make('button','','pick-thumb');see.type='button';see.setAttribute('aria-label','Посмотреть '+entry.file.name);
      see.append(artwork(entry,'strip-art'));see.onclick=()=>preview(entry);
      const del=iconButton('close','Убрать '+entry.file.name,'strip-remove');
      del.onclick=()=>{
        entries=entries.filter(x=>x!==entry);if(active===entry)active=entries[0];draw();
      };
      tile.append(see,del);return tile;
    }));
    selectedPhotos=entries.length;updateQuote();
    strip.hidden=tools.hidden=!entries.length;
    add.formNoValidate=!entries.length;
    add.textContent=entries.length ? 'В корзину · '+photos(entries.length) : 'Выбрать фотографии';
    message.textContent=entries.length ? 'Выбрано: '+photos(entries.length) : '';
    preview(active || entries[0]);
  }
  more.onclick=()=>picker.click();
  reset.onclick=()=>{entries=[];active=null;draw();add.focus();};
  picker.onchange=async()=>{
    const files=Array.from(picker.files);picker.value='';if(!files.length)return;
    picker.disabled=more.disabled=add.disabled=reset.disabled=true;message.textContent='Готовим миниатюры…';
    try {
      if(entries.length+files.length>cartStore.maxLines)throw Error('В одном заказе до '+cartStore.maxLines+' позиций.');
      const {ready,warning}=await preparePhotos(files,text=>{message.textContent=text;});
      entries.push(...ready);active=ready[0];draw();if(warning)message.textContent=warning;
    } catch(e){message.textContent=e.message;}
    finally{picker.disabled=more.disabled=add.disabled=reset.disabled=false;}
  };
  order.onsubmit=async event=>{
    event.preventDefault();if(!entries.length){picker.click();return;}
    add.disabled=picker.disabled=more.disabled=reset.disabled=true;
    try {
      await addPrints(entries,printRows(),quantity.value,order.dataset.title);
      entries=[];active=null;draw();
    } catch(e){message.textContent=e.message;}
    finally{add.disabled=picker.disabled=more.disabled=reset.disabled=false;}
  };
  draw();
  add.hidden=false;
}

order.addEventListener('input',updateQuote);
order.addEventListener('change',updateQuote);
window.addEventListener('smile-cart-updated',updateQuote);
