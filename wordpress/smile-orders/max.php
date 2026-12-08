<?php
defined('ABSPATH') || exit;

// The administrator sets both values in wp-config.php after confirming the salon's private chat.
function smile_max_enabled() {
    return !get_option('smile_preview_mode') && defined('SMILE_MAX_BOT_TOKEN') && SMILE_MAX_BOT_TOKEN !== ''
        && defined('SMILE_MAX_USER_ID') && preg_match('/^[1-9][0-9]*$/D', (string) SMILE_MAX_USER_ID);
}

add_action('smile_order_created', static function ($id) {
    if (!smile_max_enabled()) return;
    // The external request runs outside of checkout, including when the API is unavailable.
    $queued = wp_schedule_single_event(time(), 'smile_send_max_order', [$id, 0], true);
    if (is_wp_error($queued)) error_log('Smile MAX: could not queue SM-' . $id . ' (' . $queued->get_error_code() . ')');
});

add_action('smile_send_max_order', static function ($id, $attempt) {
    global $wpdb;
    if (!smile_max_enabled()) return;
    $table = smile_order_table();
    if (!$wpdb->get_var($wpdb->prepare("SELECT id FROM $table WHERE id = %d", $id))) return;
    $link = add_query_arg(['page'=>'smile-orders','order_id'=>$id], admin_url('admin.php'));
    $response = wp_remote_post(add_query_arg('user_id', SMILE_MAX_USER_ID, 'https://platform-api2.max.ru/messages'), [
        'timeout' => 10, 'redirection' => 0,
        'headers' => ['Authorization'=>SMILE_MAX_BOT_TOKEN,'Content-Type'=>'application/json'],
        'body' => wp_json_encode([
            'text' => 'Новый заказ SM-' . $id,
            'attachments' => [[
                'type' => 'inline_keyboard',
                'payload' => ['buttons' => [[['type'=>'link','text'=>'Открыть заказ','url'=>$link]]]],
            ]],
        ], JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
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
