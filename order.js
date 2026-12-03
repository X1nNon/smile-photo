const order = document.querySelector('#order');
const product = document.querySelector('#item');
const quantity = document.querySelector('#quantity');
let printFile = null;
const size = () => order.elements.namedItem('size').value;

function updatePrintPreview() {
  const dimensions = size();
  const frame = document.querySelector('#print-frame');
  const [short, long] = dimensions.split(' × ').map(Number);
  const tall = document.querySelector('#orientation').value === 'tall';
  const ratio = tall ? short / long : long / short;
  frame.style.aspectRatio = String(ratio);
  const scale = (tall ? 0.7 : 1) * ({10:55, 15:65, 20:77}[short]);
  frame.style.width = 'min(' + scale + '%, ' + 88 * ratio + 'cqh)';
  document.querySelector('#sample-size').textContent = dimensions + ' см';
  document.querySelector('#sample-paper').textContent = document.querySelector('#paper').value + ' бумага';
}

function updateService() {
  const option = product.selectedOptions[0];
  for (const group of order.querySelectorAll('[data-for-service]')) group.hidden = group.dataset.forService !== option.dataset.id;
  document.querySelector('#item-detail').textContent = option.dataset.detail;
  document.querySelector('#item-price').textContent = option.dataset.price;
}

if (product) {
  const index = new URLSearchParams(location.search).get('service');
  if (index !== null && Array.from(product.options).some(option => option.value === index)) product.value = index;
  if (/^\d+$/.test(index || '') && product.options[Number(index)]) product.selectedIndex = Number(index);
  updateService();
  product.addEventListener('change', updateService);
}

if (order.dataset.kind === 'prints') {
  order.addEventListener('change', updatePrintPreview);
  updatePrintPreview();
  const picker = document.querySelector('#local-photo');
  const photo = document.querySelector('#sample-photo');
  const reset = document.querySelector('#reset-photo');
  const status = document.querySelector('#file-status');
  const original = photo.getAttribute('src');
  const orderButton = order.querySelector('button[type="submit"]');
  let activeUrl;
  let change = 0;
  function clearPhoto() {
    change++;
    printFile = null;
    orderButton.disabled = false;
    photo.src = original;
    if (activeUrl) URL.revokeObjectURL(activeUrl);
    activeUrl = null;
    picker.value = '';
    reset.hidden = true;
    status.textContent = '';
  }
  reset.addEventListener('click', clearPhoto);
  picker.addEventListener('change', async () => {
    const file = picker.files[0];
    if (!file) return;
    const generation = ++change;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) {
      orderButton.disabled = false;
      status.textContent = 'Выберите изображение JPEG, PNG или WebP.';
      picker.value = '';
      return;
    }
    orderButton.disabled = true;
    const url = URL.createObjectURL(file);
    const candidate = new Image();
    candidate.src = url;
    try {
      await candidate.decode();
      if (generation !== change) { URL.revokeObjectURL(url); return; }
      const previous = activeUrl;
      activeUrl = url;
      photo.src = url;
      printFile = file;
      if (previous) URL.revokeObjectURL(previous);
      reset.hidden = false;
      status.textContent = 'На образце ваша фотография.';
    } catch {
      URL.revokeObjectURL(url);
      if (generation === change) {
        picker.value = '';
        status.textContent = 'Не получилось открыть снимок. Выберите другой файл.';
      }
    } finally {
      if (generation === change) orderButton.disabled = false;
    }
  });
}
if (product || order.dataset.kind === 'prints') order.addEventListener('submit', event => {
  event.preventDefault();
  if (order.dataset.kind === 'prints') {
    openCheckout({kind:'prints',service:order.dataset.title,serviceId:'prints',quantity:quantity.value,previewFile:printFile,rows:[
      ['Размер', size() + ' см'], ['Бумага', document.querySelector('#paper').value],
      ['Ориентация', document.querySelector('#orientation').selectedOptions[0].text]
    ]});
  } else {
    openCheckout({kind:order.dataset.kind,service:product.selectedOptions[0].text,serviceId:product.selectedOptions[0].dataset.id,quantity:quantity.value,rows:Array.from(order.querySelectorAll('.item-options:not([hidden]) [data-param]'), field => [field.dataset.param,field.value])});
  }
});
