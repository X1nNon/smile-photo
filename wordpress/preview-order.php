<?php
// Only executed by the private WordPress Playground blueprint, never by the installed plugin.
require '/wordpress/wp-load.php';
global $wpdb;
$table = smile_order_table();
if (!$wpdb->get_var("SELECT COUNT(*) FROM $table")) {
    $assets = WP_PLUGIN_DIR . '/smile-orders/site/assets/';
    $items = [
        ['service'=>'Фотопечать','quantity'=>10,'rows'=>[['Размер','10 × 15 см'],['Бумага','Матовая']],'note'=>'','file_name'=>'Канал.webp'],
        ['service'=>'Печать на кружке','quantity'=>1,'rows'=>[],'note'=>'Рисунок по центру','file_name'=>'Рисунок.jpg']
    ];
    $files = [base64_encode(file_get_contents($assets . 'canal-640.webp')), base64_encode(file_get_contents($assets . 'salon-share.jpg'))];
    $wpdb->insert($table, [
        'ticket'=>wp_generate_uuid4(), 'digest'=>hash('sha256','smile-playground-sample'), 'created'=>current_time('mysql',true),
        'sender'=>hash('sha256','sandbox'), 'service'=>'Пример заказа', 'details'=>wp_json_encode(['items'=>$items],JSON_UNESCAPED_UNICODE),
        'contact'=>'example@example.test','note'=>'Учебный заказ для знакомства с админкой.','file_name'=>'','file_type'=>'smile/cart',
        'file_data'=>wp_json_encode($files,JSON_UNESCAPED_SLASHES)
    ]);
}
