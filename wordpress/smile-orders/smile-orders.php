<?php
/**
 * Plugin Name: Заказы фотосалона Smile
 * Description: Принимает состав заказа и макет с сайта. Файлы доступны только из админки.
 * Version: 2.10.0
 * Requires PHP: 8.0
 */
defined('ABSPATH') || exit;
const SMILE_CONSENT_VERSION = '2026-12-08.3';
require_once __DIR__ . '/catalog.php';
require_once __DIR__ . '/cart-orders.php';
require_once __DIR__ . '/artwork.php';
require_once __DIR__ . '/max.php';
require_once __DIR__ . '/max-setup.php';
register_activation_hook(__FILE__,'smile_install_artwork');
register_deactivation_hook(__FILE__,static function () { wp_clear_scheduled_hook('smile_prune_artwork'); delete_option('smile_artwork_schema'); });

function smile_order_table() {
    global $wpdb;
    return $wpdb->prefix . 'smile_orders';
}

function smile_install_order_table() {
    global $wpdb;
    require_once ABSPATH . 'wp-admin/includes/upgrade.php';
    $table = smile_order_table();
    $charset = $wpdb->get_charset_collate();
    dbDelta("CREATE TABLE $table (
      id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
      ticket char(36) NOT NULL,
      digest char(64) NOT NULL,
      created datetime NOT NULL,
      sender char(64) NOT NULL,
      service varchar(160) NOT NULL,
      details mediumtext NOT NULL,
      contact varchar(150) NOT NULL,
      note text NOT NULL,
      file_name varchar(200) NOT NULL,
      file_type varchar(80) NOT NULL,
      file_data longtext NOT NULL,
      PRIMARY KEY  (id),
      UNIQUE KEY ticket (ticket),
      KEY recent (sender,created)
    ) $charset;");
}

function smile_order_error($message, $status = 400) {
    return new WP_Error('smile_order_error', $message, ['status' => $status]);
}

function smile_order_length($text) {
    return preg_match_all('/./us', $text);
}

function smile_order_file($upload, $kind) {
    if (!$upload || ($upload['error'] ?? null) === UPLOAD_ERR_NO_FILE) {
        return in_array($kind, ['prints', 'gifts'], true) ? smile_order_error('Добавьте файл для печати.') : ['', '', ''];
    }
    if (($upload['error'] ?? -1) !== UPLOAD_ERR_OK || !is_string($upload['tmp_name'] ?? null) || !is_uploaded_file($upload['tmp_name'])) {
        return smile_order_error('Не удалось загрузить файл. Проверьте размер и попробуйте ещё раз.');
    }
    $tmp = $upload['tmp_name'];
    $size = filesize($tmp);
    if (!$size || $size > 8 * MB_IN_BYTES) return smile_order_error('Выберите непустой файл до 8 МБ.');
    $name = sanitize_file_name(wp_basename($upload['name']));
    if ($name === '' || strlen($name) > 195) return smile_order_error('Сократите название файла.');
    $extension = strtolower(pathinfo($name, PATHINFO_EXTENSION));
    $types = ['jpg' => 'image/jpeg', 'jpeg' => 'image/jpeg', 'png' => 'image/png', 'webp' => 'image/webp'];
    if (in_array($kind, ['gifts', 'cards'], true)) unset($types['webp']);
    if (in_array($kind, ['gifts', 'copies', 'cards'], true)) $types['pdf'] = 'application/pdf';
    if (!isset($types[$extension])) return smile_order_error('Этот формат файла не поддерживается.');
    $type = $types[$extension];
    if ($type === 'application/pdf') {
        $valid = file_get_contents($tmp, false, null, 0, 5) === '%PDF-';
    } else {
        $valid = wp_get_image_mime($tmp) === $type;
    }
    if (!$valid) return smile_order_error('Содержимое файла не соответствует его формату.');
    $bytes = file_get_contents($tmp);
    if ($bytes === false || strlen($bytes) !== $size) return smile_order_error('Не удалось прочитать файл.', 500);
    return [$name, $type, $bytes];
}

function smile_order_receipt($ticket, $digest) {
    global $wpdb;
    $table = smile_order_table();
    $row = $wpdb->get_row($wpdb->prepare("SELECT id, digest FROM $table WHERE ticket = %s", $ticket));
    if (!$row) return null;
    if (!hash_equals($row->digest, $digest)) return smile_order_error('Состав заказа изменился. Откройте форму заново.', 409);
    return new WP_REST_Response(['reference' => 'SM-' . $row->id], 200);
}

function smile_order_submit(WP_REST_Request $request) {
    global $wpdb;
    $table = smile_order_table();
    $args = $request->get_body_params();
    $limits = ['ticket' => 36, 'kind' => 12, 'service' => 160, 'details' => 3000, 'contact' => 150, 'note' => 1000];
    foreach ($limits as $field => $limit) {
        $value = $args[$field] ?? '';
        if (!is_string($value) || strlen($value) > $limit * 4 || smile_order_length($value) > $limit) return smile_order_error('Проверьте поля формы.');
    }
    $ticket = $args['ticket'] ?? '';
    $kind = $args['kind'] ?? '';
    $service = sanitize_text_field($args['service'] ?? '');
    $contact = sanitize_text_field($args['contact'] ?? '');
    $note = sanitize_textarea_field($args['note'] ?? '');
    if (!wp_is_uuid($ticket, 4) || !in_array($kind, ['documents','prints','copies','gifts'], true) || !$service)
        return smile_order_error('Выберите услугу заново.');
    $phone = preg_replace('/[\s()\-]/', '', $contact);
    if (!preg_match('/^\+?[0-9]{7,15}$/D', $phone) && !preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]+$/uD', $contact))
        return smile_order_error('Укажите телефон или почту для связи.');
    $rows = json_decode($args['details'] ?? '', true);
    if (!is_array($rows) || count($rows) < 1 || count($rows) > 8) return smile_order_error('Не указан состав заказа.');
    $details = [];
    foreach ($rows as $row) {
        if (!is_array($row) || count($row) !== 2 || !is_string($row[0] ?? null) || !is_string($row[1] ?? null) ||
            smile_order_length($row[0]) > 64 || smile_order_length($row[1]) > 160) return smile_order_error('Проверьте состав заказа.');
        $details[] = [sanitize_text_field($row[0]), sanitize_text_field($row[1])];
    }
    $upload = smile_order_file($request->get_file_params()['artwork'] ?? null, $kind);
    if (is_wp_error($upload)) return $upload;
    [$name, $type, $bytes] = $upload;
    $digest = hash('sha256', wp_json_encode([$kind, $service, $details, $contact, $note, $name, hash('sha256', $bytes)]));
    $existing = smile_order_receipt($ticket, $digest);
    if ($existing !== null) return $existing;
    if ($kind === 'documents' && !smile_document_pack_available($details, smile_catalog()['tariffs']['document'])) {
        return smile_order_error('Этот комплект больше недоступен. Обновите страницу и выберите комплект заново.');
    }
    $sender = hash_hmac('sha256', $_SERVER['REMOTE_ADDR'] ?? '', wp_salt('nonce'));
    $count = $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM $table WHERE sender = %s AND created >= %s", $sender, gmdate('Y-m-d H:i:s', time() - 600)));
    if ((int) $count >= 8) return smile_order_error('Много заказов подряд. Попробуйте через несколько минут.', 429);

    // Store the order and its attachment in one private row, never in the public media library.
    $details[] = ['Согласие на обработку данных', 'Дано, редакция ' . SMILE_CONSENT_VERSION];
    $old_setting = $wpdb->suppress_errors(true);
    $inserted = $wpdb->insert($table, [
        'ticket' => $ticket, 'digest' => $digest, 'created' => current_time('mysql', true),
        'sender' => $sender, 'service' => $service, 'details' => wp_json_encode($details, JSON_UNESCAPED_UNICODE),
        'contact' => $contact, 'note' => $note, 'file_name' => $name, 'file_type' => $type,
        'file_data' => base64_encode($bytes)
    ]);
    $wpdb->suppress_errors($old_setting);
    if (!$inserted) return smile_order_receipt($ticket, $digest) ?? smile_order_error('Заказ не сохранён. Повторите отправку или свяжитесь с салоном.', 503);
    $id = (int) $wpdb->insert_id;
    do_action('smile_order_created', $id);
    return smile_new_order_response($id);
}

function smile_new_order_response($id) {
    $reference = 'SM-' . (int)$id;
    if (!get_option('smile_preview_mode')) {
        wp_mail('fotosmile30@bk.ru', 'Новый заказ ' . $reference,
            'Посмотрите заказ и файлы в разделе «Заказы Smile»: ' . admin_url('admin.php?page=smile-orders'));
    }
    return new WP_REST_Response(['reference' => $reference], 201);
}

add_action('rest_api_init', function () {
    $permission = function ($request) {
        $origin = rtrim($request->get_header('origin') ?? '', '/');
        $site = wp_parse_url(home_url('/'));
        $expected = $site['scheme'] . '://' . $site['host'] . (isset($site['port']) ? ':' . $site['port'] : '');
        if ($request->get_header('x_smile_order') !== '1' || ($origin && $origin !== $expected)) return false;
        if (($request->get_body_params()['consent'] ?? null) !== SMILE_CONSENT_VERSION) {
            return smile_order_error('Для отправки заказа нужно согласие на обработку персональных данных. Обновите страницу и поставьте отметку в форме.');
        }
        return true;
    };
    register_rest_route('smile/v1', '/orders', ['methods'=>'POST','callback'=>'smile_order_submit','permission_callback'=>$permission]);
    register_rest_route('smile/v2', '/orders', ['methods'=>'POST','callback'=>'smile_cart_submit','permission_callback'=>$permission]);
    register_rest_route('smile/v3', '/artwork', ['methods'=>'POST','callback'=>'smile_receive_artwork','permission_callback'=>$permission]);
    register_rest_route('smile/v3', '/orders', ['methods'=>'POST','callback'=>'smile_cart_submit','permission_callback'=>$permission]);
    register_rest_route('smile/v4', '/orders', ['methods'=>'POST','callback'=>'smile_cart_submit','permission_callback'=>$permission]);
});

add_action('admin_menu', function () {
    add_menu_page('Заказы Smile', 'Заказы Smile', 'manage_options', 'smile-orders', 'smile_orders_admin', 'dashicons-camera');
});

function smile_orders_admin() {
    global $wpdb;
    if (!current_user_can('manage_options')) wp_die('Нет доступа.', '', 403);
    $table = smile_order_table();
    $page = max(1, absint($_GET['pnum'] ?? 1));
    $order_id = absint($_GET['order_id'] ?? 0);
    $columns = 'id, created, service, details, contact, note, file_name';
    $orders = $order_id
        ? $wpdb->get_results($wpdb->prepare("SELECT $columns FROM $table WHERE id = %d", $order_id))
        : $wpdb->get_results($wpdb->prepare("SELECT $columns FROM $table ORDER BY id DESC LIMIT 21 OFFSET %d", ($page - 1) * 20));
    echo '<div class="wrap"><h1>Заказы Smile</h1><p><a href="' . esc_url(home_url('/')) . '">Открыть сайт салона</a> · <a href="' . esc_url(admin_url('admin.php?page=smile-catalog')) . '">Услуги и цены</a></p>';
    if ($order_id) echo '<p><a href="' . esc_url(admin_url('admin.php?page=smile-orders')) . '">Все заказы</a></p>';
    if (!$orders) echo $order_id ? '<p>Заказ не найден.</p>' : '<p>Заказов пока нет.</p>';
    foreach (array_slice($orders, 0, 20) as $row) {
        echo '<article class="card"><h2>' . esc_html('SM-' . $row->id . ' · ' . $row->service) . '</h2>';
        $details = json_decode($row->details, true);
        echo '<p>' . esc_html(get_date_from_gmt($row->created, 'd.m.Y H:i')) . '</p>';
        if (isset($details['customer_name'])) echo '<div><strong>Имя:</strong> ' . esc_html($details['customer_name']) . '</div>';
        if (is_email($row->contact)) {
            echo '<div><strong>Электронная почта:</strong> <a href="' . esc_url('mailto:' . $row->contact) . '">' . esc_html($row->contact) . '</a></div>';
        } else {
            echo '<div><strong>Контакт:</strong> ' . esc_html($row->contact) . '</div>';
        }
        if (!empty($details['phone'])) echo '<div><strong>Телефон:</strong> ' . esc_html($details['phone']) . '</div>';
        if (isset($details['items'])) {
            smile_cart_admin_items($row->id, $details['items']);
            if (isset($details['consent'])) echo '<p>Согласие на обработку данных дано при отправке заказа. Редакция ' . esc_html($details['consent']) . '.</p>';
        } else {
            echo '<ul>';
            foreach ($details as [$label, $value]) echo '<li>' . esc_html($label . ': ' . $value) . '</li>';
            echo '</ul>';
        }
        echo '<p>' . nl2br(esc_html($row->note)) . '</p>';
        if ($row->file_name !== '') {
            $url = add_query_arg(['action' => 'smile_download', 'id' => $row->id], admin_url('admin-post.php'));
            echo '<p><a href="' . esc_url(wp_nonce_url($url, 'smile_file_' . $row->id)) . '">' . esc_html('Скачать ' . $row->file_name) . '</a></p>';
        }
        echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="smile_delete"><input type="hidden" name="id" value="' . (int) $row->id . '">';
        wp_nonce_field('smile_delete_' . $row->id);
        echo '<details><summary>Удалить заказ</summary><p>Заказ и все вложения будут удалены.</p><button type="submit" class="button">Подтвердить удаление</button></details></form></article>';
    }
    $url = admin_url('admin.php?page=smile-orders');
    if ($page > 1) echo '<a href="' . esc_url(add_query_arg('pnum', $page - 1, $url)) . '">Новые заказы</a> ';
    if (count($orders) > 20) echo '<a href="' . esc_url(add_query_arg('pnum', $page + 1, $url)) . '">Предыдущие заказы</a>';
    echo '</div>';
}

add_action('admin_post_smile_download', function () {
    global $wpdb;
    if (!current_user_can('manage_options')) wp_die('Нет доступа.', '', 403);
    $id = absint($_GET['id'] ?? 0);
    check_admin_referer('smile_file_' . $id);
    $table = smile_order_table();
    $file = $wpdb->get_row($wpdb->prepare("SELECT file_name, file_data FROM $table WHERE id = %d", $id));
    if (!$file || !$file->file_name) wp_die('Файл не найден.', '', 404);
    nocache_headers();
    header('X-Content-Type-Options: nosniff');
    header('Content-Type: application/octet-stream');
    header("Content-Disposition: attachment; filename*=UTF-8''" . rawurlencode($file->file_name));
    echo base64_decode($file->file_data);
    exit;
});

add_action('admin_post_smile_delete', function () {
    global $wpdb;
    if (!current_user_can('manage_options') || $_SERVER['REQUEST_METHOD'] !== 'POST') wp_die('Нет доступа.', '', 403);
    $id = absint($_POST['id'] ?? 0);
    check_admin_referer('smile_delete_' . $id);
    $table=smile_order_table();
    $ticket=$wpdb->get_var($wpdb->prepare("SELECT ticket FROM $table WHERE id=%d AND file_type='smile/album'",$id));
    if ($wpdb->delete($table, ['id'=>$id], ['%d']) && $ticket) $wpdb->delete(smile_artwork_table(),['ticket'=>$ticket]);
    wp_safe_redirect(admin_url('admin.php?page=smile-orders'));
    exit;
});
