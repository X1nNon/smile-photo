<?php
defined('ABSPATH') || exit;

function smile_cart_submit(WP_REST_Request $request) {
    global $wpdb;
    $args = $request->get_body_params();
    foreach (['ticket'=>36,'contact'=>150,'note'=>1000,'items'=>40000] as $key=>$limit) {
        if (!is_string($args[$key] ?? '') || smile_order_length($args[$key] ?? '') > $limit) return smile_order_error('Проверьте данные заказа.');
    }
    $ticket=$args['ticket'] ?? '';
    $contact=sanitize_text_field($args['contact'] ?? '');
    $note=sanitize_textarea_field($args['note'] ?? '');
    if (!wp_is_uuid($ticket,4)) return smile_order_error('Не указан номер отправки.');
    if (!preg_match('/^\+?[0-9]{7,15}$/D',preg_replace('/[\s()\-]/','',$contact)) && !is_email($contact)) return smile_order_error('Укажите телефон или почту.');
    $input=json_decode($args['items'] ?? '',true);
    if (!is_array($input) || !$input || count($input)>20 || array_keys($input)!==range(0,count($input)-1)) return smile_order_error('Добавьте от 1 до 20 позиций.');
    $uploads=$request->get_file_params();
    $sum=0;
    foreach ($uploads as $key=>$upload) {
        if (!preg_match('/^artwork_([0-9]+)$/D',$key,$m) || !isset($input[(int)$m[1]]) || !is_int($upload['size'] ?? null)) return smile_order_error('Проверьте вложения.');
        $sum+=$upload['size'];
    }
    if ($sum>16*MB_IN_BYTES) return smile_order_error('Общий размер файлов превышает 16 МБ.');
    $catalog=smile_catalog();
    $items=[]; $files=[]; $identity=[]; $available=true;
    foreach ($input as $i=>$entry) {
        if (!is_array($entry)) return smile_order_error('Проверьте позиции.');
        $kind=$entry['kind'] ?? ''; $id=$entry['serviceId'] ?? '';
        if (!is_string($id) || strlen($id)>80 || !in_array($kind,['documents','prints','gifts','copies'],true)) return smile_order_error('Неизвестная услуга.');
        $services = $kind==='documents' ? [$catalog['document']] : ($kind==='prints' ? [$catalog['prints']] : $catalog[$kind]);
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
        $upload=$uploads['artwork_'.$i] ?? null;
        if (!is_bool($entry['attached'] ?? null) || $entry['attached'] !== (bool)$upload) return smile_order_error('Файл позиции не получен. Проверьте лимит загрузки и повторите отправку.');
        $result=smile_order_file($upload,$kind);
        if (is_wp_error($result)) return $result;
        [$name,$type,$bytes]=$result;
        $identity[]=[$kind,$id,$quantity,$details,$comment,$name,hash('sha256',$bytes)];
        $items[]=['service'=>$service,'quantity'=>$quantity,'rows'=>$details,'note'=>$comment,'file_name'=>$name];
        $files[]=$name===''?null:base64_encode($bytes);
        unset($result,$bytes);
    }
    $digest=hash('sha256',wp_json_encode([$contact,$note,$identity]));
    $existing=smile_order_receipt($ticket,$digest);
    if ($existing!==null) return $existing;
    if (!$available) return smile_order_error('Услуга больше недоступна. Обновите состав корзины.');
    $sender=hash_hmac('sha256',$_SERVER['REMOTE_ADDR'] ?? '',wp_salt('nonce'));
    $table=smile_order_table();
    $recent=$wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $table WHERE sender = %s AND created >= %s",$sender,gmdate('Y-m-d H:i:s',time()-600)));
    if ((int)$recent>=8) return smile_order_error('Много заказов подряд. Попробуйте позже.',429);
    $order=['ticket'=>$ticket,'digest'=>$digest,'created'=>current_time('mysql',true),'sender'=>$sender,
        'service'=>count($items)===1?$items[0]['service']:'Общий заказ','details'=>wp_json_encode(['items'=>$items],JSON_UNESCAPED_UNICODE),
        'contact'=>$contact,'note'=>$note,'file_name'=>'','file_type'=>'smile/cart','file_data'=>wp_json_encode($files,JSON_UNESCAPED_SLASHES)];
    unset($files);
    $restore=$wpdb->suppress_errors(true);
    $ok=$wpdb->insert($table,$order);
    $wpdb->suppress_errors($restore);
    if (!$ok) return smile_order_receipt($ticket,$digest) ?? smile_order_error('Заказ не сохранён. Попробуйте ещё раз или свяжитесь с салоном.',503);
    return new WP_REST_Response(['reference'=>'SM-'.$wpdb->insert_id],201);
}

function smile_cart_admin_items($id,$items) {
    foreach ($items as $i=>$item) {
        echo '<section style="border-top:1px solid #dcdcde;padding:8px 0"><h3>'.esc_html(($i+1).'. '.$item['service'].' · '.$item['quantity'].' шт.').'</h3>';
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
    $order=$wpdb->get_row($wpdb->prepare("SELECT details,file_data FROM $table WHERE id=%d AND file_type='smile/cart'",$id));
    $item=$order?(json_decode($order->details,true)['items'][$i] ?? null):null;
    if (!$item || !$item['file_name']) wp_die('Файл не найден.','',['response'=>404]);
    $data=json_decode($order->file_data,true)[$i] ?? null;
    if (!is_string($data)) wp_die('Файл не найден.','',['response'=>404]);
    nocache_headers();
    header('X-Content-Type-Options: nosniff');header('Content-Type: application/octet-stream');
    header("Content-Disposition: attachment; filename*=UTF-8''".rawurlencode($item['file_name']));
    echo base64_decode($data);exit;
});
