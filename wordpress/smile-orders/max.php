<?php
defined('ABSPATH') || exit;

function smile_max_fixed_config() {
    return defined('SMILE_MAX_BOT_TOKEN') && SMILE_MAX_BOT_TOKEN !== '' && defined('SMILE_MAX_USER_ID')
        && preg_match('/^[1-9][0-9]*$/D', (string) SMILE_MAX_USER_ID);
}

function smile_max_recipient() {
    if (get_option('smile_preview_mode')) return '';
    if (smile_max_fixed_config()) return (string) SMILE_MAX_USER_ID;
    $config = get_option('smile_max_bot', []);
    return (string) ($config['recipient'] ?? '');
}

function smile_max_request($method, $path, $token, $body = null) {
    $args = ['method'=>$method, 'timeout'=>10, 'redirection'=>0,
        'sslcertificates'=>__DIR__ . '/max-ca.pem',
        'headers'=>['Authorization'=>$token, 'Content-Type'=>'application/json']];
    if ($body !== null) $args['body'] = wp_json_encode($body, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    return wp_remote_request('https://platform-api2.max.ru' . $path, $args);
}

add_action('smile_order_created', static function ($id) {
    if (smile_max_recipient() === '') return;
    // The external request runs outside of checkout, including when the API is unavailable.
    $queued = wp_schedule_single_event(time(), 'smile_send_max_order', [$id, 0], true);
    if (is_wp_error($queued)) error_log('Smile MAX: could not queue SM-' . $id . ' (' . $queued->get_error_code() . ')');
});

add_action('smile_send_max_order', static function ($id, $attempt) {
    global $wpdb;
    $recipient = smile_max_recipient();
    if ($recipient === '') return;
    $table = smile_order_table();
    if (!$wpdb->get_var($wpdb->prepare("SELECT id FROM $table WHERE id = %d", $id))) return;
    $link = add_query_arg(['page'=>'smile-orders','order_id'=>$id], admin_url('admin.php'));
    $config = get_option('smile_max_bot', []);
    $token = smile_max_fixed_config() ? SMILE_MAX_BOT_TOKEN : smile_max_open_token($config['token'] ?? '');
    if (!$token) {
        error_log('Smile MAX: token unavailable for SM-' . $id);
        return;
    }
    $response = smile_max_request('POST', '/messages?user_id=' . rawurlencode($recipient), $token, [
        'text' => 'Новый заказ SM-' . $id,
        'attachments' => [[
            'type' => 'inline_keyboard',
            'payload' => ['buttons' => [[['type'=>'link','text'=>'Открыть заказ','url'=>$link]]]],
        ]],
    ]);
    $status = (int) wp_remote_retrieve_response_code($response);
    if ($status >= 200 && $status < 300) return;
    $delays = [MINUTE_IN_SECONDS, 5 * MINUTE_IN_SECONDS, 30 * MINUTE_IN_SECONDS];
    if (($status === 0 || $status === 429 || $status >= 500) && isset($delays[$attempt])) {
        $delay = max($delays[$attempt], (int) wp_remote_retrieve_header($response, 'retry-after'));
        $queued = wp_schedule_single_event(time() + $delay, 'smile_send_max_order', [$id, $attempt + 1], true);
        if (!is_wp_error($queued)) return;
    }
    error_log(sprintf('Smile MAX: delivery of SM-%d unconfirmed (HTTP %d, attempt %d)', $id, $status, $attempt + 1));
}, 10, 2);
