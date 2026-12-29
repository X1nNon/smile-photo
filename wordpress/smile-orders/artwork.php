<?php
defined('ABSPATH') || exit;

function smile_artwork_table() {
    global $wpdb;
    return $wpdb->prefix . 'smile_artwork';
}

// A receipt becomes visible only after all its private files have arrived.
// Each query carries at most one original, independently of the number of photos.
function smile_install_artwork() {
    if (get_option('smile_artwork_schema') === '1') return;
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    smile_install_order_table();
    if ($wpdb->last_error) return;
    $table = smile_artwork_table();
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE $table (
      ticket char(36) NOT NULL,
      line_no smallint unsigned NOT NULL,
      kind varchar(12) NOT NULL,
      file_name varchar(200) NOT NULL,
      digest char(64) NOT NULL,
      file_size bigint unsigned NOT NULL,
      file_data longtext NOT NULL,
      created datetime NOT NULL,
      sender char(64) NOT NULL,
      PRIMARY KEY  (ticket,line_no),
      KEY recent (sender,created),
      KEY expiry (created)
    ) $charset;");
    if (!$wpdb->last_error) {
        update_option('smile_artwork_schema', '1', false);
        if (!wp_next_scheduled('smile_prune_artwork')) wp_schedule_event(time()+HOUR_IN_SECONDS,'daily','smile_prune_artwork');
    }
}
add_action('plugins_loaded','smile_install_artwork');
add_action('smile_prune_artwork', function () {
    global $wpdb;
    $parts = smile_artwork_table();
    $orders = smile_order_table();
    $cutoff = gmdate('Y-m-d H:i:s',time()-DAY_IN_SECONDS);
    $wpdb->query($wpdb->prepare("DELETE FROM $parts WHERE created < %s AND NOT EXISTS (SELECT 1 FROM $orders WHERE $orders.ticket=$parts.ticket)",$cutoff));
});

function smile_receive_artwork(WP_REST_Request $request) {
    global $wpdb;
    $ticket=$request->get_param('ticket');
    $line=filter_var($request->get_param('line'),FILTER_VALIDATE_INT,['options'=>['min_range'=>0,'max_range'=>59]]);
    $kind=$request->get_param('kind');
    if (!is_string($ticket) || !wp_is_uuid($ticket,4) || $line===false || !in_array($kind,['prints','gifts','copies','documents','cards','retouch'],true))
        return smile_order_error('Проверьте состав заказа.');
    $uploads=$request->get_file_params();
    if (count($uploads)!==1 || empty($uploads['artwork'])) return smile_order_error('Файл не получен.');
    $result=smile_order_file($uploads['artwork'],$kind);
    if (is_wp_error($result)) return $result;
    [$name,$type,$bytes]=$result;
    if ($name==='') return smile_order_error('Прикрепите непустой файл.');
    $digest=hash('sha256',$bytes);
    $table=smile_artwork_table();
    $select=$wpdb->prepare("SELECT digest, kind, file_name FROM $table WHERE ticket=%s AND line_no=%d",$ticket,$line);
    $existing=$wpdb->get_row($select);
    $match=static function($row) use ($digest,$kind,$name) {
        return $row && hash_equals($row->digest,$digest) && $row->kind===$kind && $row->file_name===$name;
    };
    if ($existing) {
        if (!$match($existing)) return smile_order_error('Файл этой позиции изменился. Обновите корзину.',409);
        // A retry near the end of the retention window keeps an unfinished upload alive.
        $wpdb->update($table,['created'=>current_time('mysql',true)],['ticket'=>$ticket,'line_no'=>$line]);
        return new WP_REST_Response(['received'=>true],200);
    }
    $orders=smile_order_table();
    if ($wpdb->get_var($wpdb->prepare("SELECT id FROM $orders WHERE ticket=%s",$ticket))) return smile_order_error('Заказ уже оформлен.',409);
    $sender=hash_hmac('sha256',$_SERVER['REMOTE_ADDR'] ?? '',wp_salt('nonce'));
    $since=gmdate('Y-m-d H:i:s',time()-600);
    $rate=$wpdb->get_row($wpdb->prepare("SELECT COUNT(*) AS files, SUM(file_size) AS bytes FROM $table WHERE sender=%s AND created >= %s",$sender,$since));
    if ($rate && ((int)$rate->files>=140 || (int)$rate->bytes+strlen($bytes)>500*MB_IN_BYTES)) return smile_order_error('Слишком много загрузок подряд. Попробуйте позже.',429);
    $total=$wpdb->get_var($wpdb->prepare("SELECT SUM(file_size) FROM $table WHERE ticket=%s",$ticket));
    if ((int)$total+strlen($bytes)>200*MB_IN_BYTES) return smile_order_error('Общий размер файлов превышает 200 МБ.');
    $previous=$wpdb->suppress_errors(true);
    $saved=$wpdb->insert($table,['ticket'=>$ticket,'line_no'=>$line,'kind'=>$kind,'file_name'=>$name,'digest'=>$digest,
        'file_size'=>strlen($bytes),'file_data'=>base64_encode($bytes),'created'=>current_time('mysql',true),'sender'=>$sender]);
    $wpdb->suppress_errors($previous);
    if (!$saved && !$match($wpdb->get_row($select))) return smile_order_error('Не удалось сохранить файл. Повторите отправку.',503);
    return new WP_REST_Response(['received'=>true],201);
}
