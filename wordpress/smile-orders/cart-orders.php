<?php
defined('ABSPATH') || exit;

// Rebuild the salon's price from the saved tariff. The browser's quote is informational.
function smile_studio_details($kind, $rows, $tariff, $attached) {
    $values = array_column($rows, 1, 0);
    $labels = $kind === 'cards' ? ['Тираж','Печать','Макет','Ламинация'] : ['Обработка','Оригинал'];
    unset($values['Расчёт на сайте']);
    if (array_diff($labels, array_keys($values)) || count($values) !== count($labels)) {
        return smile_order_error('Проверьте параметры услуги.');
    }
    $result = [];
    foreach ($labels as $name) $result[] = [$name, $values[$name]];
    if ($kind === 'cards') {
        $column = array_search($values['Тираж'], array_map(static function ($n) { return $n.' шт.'; }, $tariff['steps']), true);
        $ready = $values['Макет'] === 'Готовый макет';
        $design = $ready ? 0 : ($tariff['fixed'][$values['Макет']] ?? null);
        $finish = $values['Ламинация'] === 'Без ламинации' ? 0 : ($tariff['extras'][$values['Ламинация']] ?? null);
        if ($column === false || !isset($tariff['variants'][$values['Печать']][$column], $design, $finish)) {
            return smile_order_error('Проверьте тираж и параметры визиток.');
        }
        if ($ready && !$attached) return smile_order_error('Прикрепите готовый макет визиток.');
        $price = $tariff['variants'][$values['Печать']][$column] + $design + $finish * $tariff['steps'][$column];
        $quote = number_format($price,0,',',' ').' ₽ за тираж';
    } else {
        $work = $values['Обработка'];
        $price = $tariff['variants'][$work][0] ?? null;
        if (!$price || $values['Оригинал'] !== ($attached ? 'Файл' : 'Принесу в салон') ||
                ($work === 'Сканирование 600 dpi' && $attached)) {
            return smile_order_error('Проверьте вид обработки и способ передачи фотографии.');
        }
        $quote = number_format($price,0,',',' ').' ₽ за фото';
        if (in_array($work, $tariff['estimates'], true)) $quote = 'от '.$quote.' · Согласовать после просмотра фото';
    }
    $result[] = ['Расчёт на сайте', $quote];
    return $result;
}

function smile_cart_submit(WP_REST_Request $request) {
    global $wpdb;
    $separate_contacts = $request->get_route() === '/smile/v4/orders';
    $staged = $separate_contacts || $request->get_route() === '/smile/v3/orders';
    $limit_items = $staged ? 60 : 20;
    $args = $request->get_body_params();
    $contact_limits = $separate_contacts ? ['customer_name'=>100,'email'=>150,'phone'=>32] : ['contact'=>150];
    foreach ($contact_limits + ['ticket'=>36,'note'=>1000,'items'=>120000] as $key=>$limit) {
        if (!is_string($args[$key] ?? '') || smile_order_length($args[$key] ?? '') > $limit) return smile_order_error('Проверьте данные заказа.');
    }
    $ticket=$args['ticket'] ?? '';
    $note=sanitize_textarea_field($args['note'] ?? '');
    if (!wp_is_uuid($ticket,4)) return smile_order_error('Не указан номер отправки.');
    if ($separate_contacts) {
        $customer_name = sanitize_text_field($args['customer_name'] ?? '');
        $contact = trim($args['email'] ?? '');
        $phone = trim($args['phone'] ?? '');
        if ($customer_name === '') return smile_order_error('Укажите имя.');
        if (!is_email($contact)) return smile_order_error('Укажите адрес электронной почты.');
        $number = preg_replace('/[\s()\-]/', '', $phone);
        if (!preg_match('/^(?:\+7|[78])?([0-9]{3})([0-9]{3})([0-9]{2})([0-9]{2})$/D', $number, $groups)) {
            return smile_order_error('Введите полный номер телефона, например +7 (999) 123-45-67.');
        }
        $phone = "+7 ({$groups[1]}) {$groups[2]}-{$groups[3]}-{$groups[4]}";
    } else {
        $contact=sanitize_text_field($args['contact'] ?? '');
        if (!preg_match('/^\+?[0-9]{7,15}$/D',preg_replace('/[\s()\-]/','',$contact)) && !is_email($contact)) return smile_order_error('Укажите телефон или почту.');
    }
    $input=json_decode($args['items'] ?? '',true);
    if (!is_array($input) || !$input || count($input)>$limit_items || array_keys($input)!==range(0,count($input)-1)) return smile_order_error('Добавьте от 1 до '.$limit_items.' позиций.');
    $uploads=$request->get_file_params();
    $sum=0;
    foreach ($uploads as $key=>$upload) {
        if (!preg_match('/^artwork_([0-9]+)$/D',$key,$m) || !isset($input[(int)$m[1]]) || !is_int($upload['size'] ?? null)) return smile_order_error('Проверьте вложения.');
        $sum+=$upload['size'];
    }
    if ($sum>16*MB_IN_BYTES) return smile_order_error('Общий размер файлов превышает 16 МБ.');
    $parts=[];
    if ($staged) {
        if ($uploads) return smile_order_error('Передайте файлы отдельно перед отправкой заказа.');
        $artwork=smile_artwork_table();
        $records=$wpdb->get_results($wpdb->prepare("SELECT line_no,kind,file_name,digest,file_size FROM $artwork WHERE ticket=%s",$ticket));
        if (!is_array($records)) return smile_order_error('Не удалось проверить файлы.',503);
        $parts=array_column($records,null,'line_no');
        if (array_sum(array_column($records,'file_size'))>200*MB_IN_BYTES) return smile_order_error('Общий размер файлов превышает 200 МБ.');
    }
    $catalog=smile_catalog();
    $items=[]; $files=[]; $identity=[]; $available=true;
    foreach ($input as $i=>$entry) {
        if (!is_array($entry)) return smile_order_error('Проверьте позиции.');
        $kind=$entry['kind'] ?? ''; $id=$entry['serviceId'] ?? '';
        if (!is_string($id) || strlen($id)>80 || !in_array($kind,['documents','prints','gifts','copies','cards','retouch'],true)) return smile_order_error('Неизвестная услуга.');
        $services = in_array($kind,['copies','gifts'],true) ? $catalog[$kind] : [$catalog[$kind==='documents' ? 'document' : $kind]];
        $matched=array_column($services,'title','id');
        $service=$matched[$id] ?? '';
        if ($service==='') $available=false;
        $quantity=$entry['quantity'] ?? 0; $rows=$entry['rows'] ?? null; $comment=$entry['note'] ?? '';
        if (!is_int($quantity) || $quantity<1 || $quantity>9999 || !is_string($comment) || smile_order_length($comment)>300 || !is_array($rows) || count($rows)>8) return smile_order_error('Проверьте количество и параметры позиции.');
        $comment=sanitize_text_field($comment);
        $details=[];
        foreach ($rows as $pair) {
            if (!is_array($pair) || count($pair)!==2 || !is_string($pair[0] ?? null) || !is_string($pair[1] ?? null) || smile_order_length($pair[0])>64 || smile_order_length($pair[1])>160) return smile_order_error('Проверьте параметры печати.');
            $details[]=[sanitize_text_field($pair[0]),sanitize_text_field($pair[1])];
        }
        if (!is_bool($entry['attached'] ?? null)) return smile_order_error('Проверьте вложения.');
        $mode = array_column($details, 1, 0)['Получение'] ?? '';
        if ($kind === 'documents' && !smile_document_pack_available($details, $catalog['tariffs']['document'])) {
            $available = false;
        }
        if ($kind === 'documents' && $mode === 'Печать своего фото' && !$entry['attached']) return smile_order_error('Прикрепите готовое фото для печати.');
        if ($staged) {
            $part=$parts[$i] ?? null;
            if ($entry['attached']!==(bool)$part || ($part && $part->kind!==$kind) || (!$part && in_array($kind,['prints','gifts'],true))) return smile_order_error('Получены не все файлы. Повторите отправку.');
            $name=$part->file_name ?? '';
            $file_digest=$part->digest ?? hash('sha256','');
            unset($parts[$i]);
        } else {
            $upload=$uploads['artwork_'.$i] ?? null;
            if ($entry['attached'] !== (bool)$upload) return smile_order_error('Файл позиции не получен. Проверьте лимит загрузки и повторите отправку.');
            $result=smile_order_file($upload,$kind);
            if (is_wp_error($result)) return $result;
            [$name,$type,$bytes]=$result;
            $file_digest=hash('sha256',$bytes);
            $files[]=$name===''?null:base64_encode($bytes);
            unset($result,$bytes);
        }
        $identity[]=[$kind,$id,$quantity,$details,$comment,$name,$file_digest];
        if (in_array($kind,['cards','retouch'],true)) {
            if ($quantity !== 1 || $kind !== $id) return smile_order_error('Добавьте каждый тираж или фото отдельно.');
            $details = smile_studio_details($kind, $details, $catalog['tariffs'][$kind], $entry['attached']);
            if (is_wp_error($details)) return $details;
        }
        $items[]=['kind'=>$kind,'service'=>$service,'quantity'=>$quantity,'rows'=>$details,'note'=>$comment,'file_name'=>$name];
    }
    if ($parts) return smile_order_error('Состав файлов изменился. Проверьте корзину.');
    $order_identity=[$contact,$note,$identity];
    $order_details=['items'=>$items,'consent'=>SMILE_CONSENT_VERSION];
    if ($separate_contacts) {
        $order_details['customer_name']=$customer_name;
        $order_details['phone']=$phone;
        $order_identity[]=[$customer_name,$phone];
    }
    $digest=hash('sha256',wp_json_encode($order_identity));
    $existing=smile_order_receipt($ticket,$digest);
    if ($existing!==null) return $existing;
    if (!$available) return smile_order_error('Услуга или комплект больше недоступны. Обновите страницу и выберите услугу заново.');
    $sender=hash_hmac('sha256',$_SERVER['REMOTE_ADDR'] ?? '',wp_salt('nonce'));
    $table=smile_order_table();
    $recent=$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $table WHERE sender = %s AND created >= %s",$sender,gmdate('Y-m-d H:i:s',time()-600)));
    if ((int)$recent>=8) return smile_order_error('Много заказов подряд. Попробуйте позже.',429);
    $order=['ticket'=>$ticket,'digest'=>$digest,'created'=>current_time('mysql',true),'sender'=>$sender,
        'service'=>count($items)===1?$items[0]['service']:'Общий заказ','details'=>wp_json_encode($order_details,JSON_UNESCAPED_UNICODE),
        'contact'=>$contact,'note'=>$note,'file_name'=>'','file_type'=>$staged?'smile/album':'smile/cart','file_data'=>$staged?'':wp_json_encode($files,JSON_UNESCAPED_SLASHES)];
    unset($files);
    $restore=$wpdb->suppress_errors(true);
    $ok=$wpdb->insert($table,$order);
    $wpdb->suppress_errors($restore);
    if (!$ok) return smile_order_receipt($ticket,$digest) ?? smile_order_error('Заказ не сохранён. Попробуйте ещё раз или свяжитесь с салоном.',503);
    $id = (int) $wpdb->insert_id;
    do_action('smile_order_created', $id);
    return smile_new_order_response($id);
}

function smile_cart_admin_items($id,$items) {
    foreach ($items as $i=>$item) {
        $details = array_column($item['rows'], 1, 0);
        $is_document = isset($item['kind']) ? $item['kind'] === 'documents' : isset($details['Документ'], $details['Получение']);
        $quantity = $is_document && ($details['Получение'] ?? '') !== 'Печать своего фото'
            ? (($details['Получение'] ?? '') === 'Цифровой файл' ? 'Файлы: ' : 'Комплекты: ') . $item['quantity']
            : $item['quantity'].' шт.';
        if (($item['kind'] ?? '') === 'cards') $quantity = '90 × 50 мм';
        if (($item['kind'] ?? '') === 'retouch') $quantity = '1 фото';
        echo '<section style="border-top:1px solid #dcdcde;padding:8px 0"><h3>'.esc_html(($i+1).'. '.$item['service'].' · '.$quantity).'</h3>';
        foreach ($item['rows'] as [$label,$value]) echo '<div>'.esc_html($label.': '.$value).'</div>';
        if ($item['note']!=='') echo '<p>'.esc_html($item['note']).'</p>';
        if ($item['file_name']!=='') {
            $url=add_query_arg(['action'=>'smile_cart_download','id'=>$id,'line'=>$i],admin_url('admin-post.php'));
            echo '<a href="'.esc_url(wp_nonce_url($url,'smile_line_'.$id.'_'.$i)).'">'.esc_html('Скачать '.$item['file_name']).'</a>';
        }
        echo '</section>';
    }
}
add_action('admin_post_smile_cart_download',function () {
    global $wpdb;
    if (!current_user_can('manage_options')) wp_die('Нет доступа.','',['response'=>403]);
    $id=absint($_GET['id'] ?? 0); $i=absint($_GET['line'] ?? 0);
    check_admin_referer('smile_line_'.$id.'_'.$i);
    $table=smile_order_table();
    $order=$wpdb->get_row($wpdb->prepare("SELECT ticket,details,file_type FROM $table WHERE id=%d AND file_type IN ('smile/cart','smile/album')",$id));
    $item=$order?(json_decode($order->details,true)['items'][$i] ?? null):null;
    if (!$item || !$item['file_name']) wp_die('Файл не найден.','',['response'=>404]);
    if ($order->file_type==='smile/album') {
        $files=smile_artwork_table();
        $data=$wpdb->get_var($wpdb->prepare("SELECT file_data FROM $files WHERE ticket=%s AND line_no=%d",$order->ticket,$i));
    } else {
        $legacy=$wpdb->get_var($wpdb->prepare("SELECT file_data FROM $table WHERE id=%d",$id));
        $data=json_decode($legacy,true)[$i] ?? null;
    }
    if (!is_string($data)) wp_die('Файл не найден.','',['response'=>404]);
    nocache_headers();
    header('X-Content-Type-Options: nosniff');header('Content-Type: application/octet-stream');
    header("Content-Disposition: attachment; filename*=UTF-8''".rawurlencode($item['file_name']));
    echo base64_decode($data);exit;
});
