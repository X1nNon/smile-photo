<?php
defined('ABSPATH') || exit;

const SMILE_MAX_HANDLE = 'id262705497580_1_bot';

function smile_max_seal_token($token) {
    $iv = random_bytes(12);
    $key = hash_hmac('sha256', 'smile-max-token', wp_salt('auth'), true);
    $cipher = openssl_encrypt($token, 'aes-256-gcm', $key, OPENSSL_RAW_DATA, $iv, $tag);
    return $cipher === false ? false : base64_encode($iv . $tag . $cipher);
}

function smile_max_open_token($encoded) {
    $data = base64_decode($encoded, true);
    if ($data === false || strlen($data) <= 28) return false;
    $key = hash_hmac('sha256', 'smile-max-token', wp_salt('auth'), true);
    return openssl_decrypt(substr($data, 28), 'aes-256-gcm', $key, OPENSSL_RAW_DATA,
        substr($data, 0, 12), substr($data, 12, 16));
}

function smile_max_webhook_secret($bot_id) {
    return hash_hmac('sha256', 'smile-max-hook:' . $bot_id, wp_salt('secure_auth'));
}

function smile_max_new_invite($config) {
    $config['invite'] = bin2hex(random_bytes(24));
    $config['expires'] = time() + 2 * DAY_IN_SECONDS;
    return $config;
}

function smile_max_setup_bot($token) {
    if (!preg_match('/^[!-~]{1,512}$/D', $token)) return 'invalid';
    $response = smile_max_request('GET', '/me', $token);
    $status = (int) wp_remote_retrieve_response_code($response);
    if ($status === 401 || $status === 403) return 'invalid';
    $bot = json_decode(wp_remote_retrieve_body($response), true);
    if ($status !== 200 || empty($bot['is_bot']) || empty($bot['user_id'])) return 'unavailable';
    if (strtolower($bot['username'] ?? '') !== SMILE_MAX_HANDLE) return 'mismatch';
    $sealed = smile_max_seal_token($token);
    if ($sealed === false) return 'storage';
    $url = rest_url('smile/v1/max-start');
    $response = smile_max_request('POST', '/subscriptions', $token, [
        'url'=>$url, 'secret'=>smile_max_webhook_secret($bot['user_id']), 'update_types'=>['bot_started'],
    ]);
    $subscription = json_decode(wp_remote_retrieve_body($response), true);
    if ((int) wp_remote_retrieve_response_code($response) !== 200 || ($subscription['success'] ?? false) !== true) return 'subscription';
    $config = get_option('smile_max_bot', []);
    if (($config['id'] ?? '') !== (string) $bot['user_id']) {
        $config = smile_max_new_invite(['id'=>(string) $bot['user_id']]);
    }
    $config['token'] = $sealed;
    return update_option('smile_max_bot', $config, false) ? 'saved' : 'storage';
}

add_action('admin_menu', static function () {
    add_submenu_page('smile-orders', 'Уведомления в MAX', 'Уведомления в MAX', 'manage_options', 'smile-max', 'smile_max_settings');
}, 20);

add_action('admin_post_smile_max_setup', static function () {
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !current_user_can('manage_options')) wp_die('Нет доступа.', '', ['response'=>403]);
    check_admin_referer('smile_max_setup');
    if (get_option('smile_preview_mode') || smile_max_fixed_config()) wp_die('Настройки доступны только на рабочем сайте без фиксированного получателя.');
    if (isset($_POST['renew'])) {
        $config = get_option('smile_max_bot', []);
        $status = 'storage';
        if (!empty($config['token']) && empty($config['recipient'])) {
            $status = update_option('smile_max_bot', smile_max_new_invite($config), false) ? 'saved' : 'storage';
        }
    } else {
        $token = $_POST['max_token'] ?? '';
        $status = is_string($token) ? smile_max_setup_bot(trim(wp_unslash($token))) : 'invalid';
    }
    wp_safe_redirect(add_query_arg(['page'=>'smile-max','result'=>$status], admin_url('admin.php')));
    exit;
});

function smile_max_settings() {
    if (!current_user_can('manage_options')) wp_die('Нет доступа.');
    echo '<div class="wrap"><h1>Уведомления в MAX</h1>';
    if (get_option('smile_preview_mode') || smile_max_fixed_config()) {
        echo '<p>' . (smile_max_fixed_config() ? 'Бот настроен через конфигурацию хостинга.' : 'Отправка отключена в демонстрационной версии.') . '</p></div>';
        return;
    }
    $messages = ['saved'=>'Настройки сохранены.', 'invalid'=>'MAX не принял ключ. Скопируйте токен доступа из настроек бота целиком.',
        'mismatch'=>'Ключ принадлежит другому боту. Нужен токен бота ' . SMILE_MAX_HANDLE . '.',
        'unavailable'=>'Не удалось связаться с MAX. Попробуйте позже.', 'storage'=>'Не удалось сохранить настройки.',
        'subscription'=>'MAX не подтвердил адрес сайта для привязки чата. Повторите попытку или сообщите администратору.'];
    $result = sanitize_key($_GET['result'] ?? '');
    if (isset($messages[$result])) echo '<div class="notice ' . ($result === 'saved' ? 'notice-success' : 'notice-error') . '"><p>' . esc_html($messages[$result]) . '</p></div>';
    $config = get_option('smile_max_bot', []);
    echo '<p>Бот салона: <strong>' . esc_html(SMILE_MAX_HANDLE) . '</strong></p>';
    if (!empty($config['recipient'])) {
        echo '<p>Чат привязан. Уведомления о новых заказах включены.</p>';
    } elseif (!empty($config['invite']) && $config['expires'] > time()) {
        $link = 'https://max.ru/' . SMILE_MAX_HANDLE . '?start=' . $config['invite'];
        echo '<p><label for="smile-invite"><strong>Личная ссылка для Кристины</strong></label></p><input id="smile-invite" class="large-text code" readonly value="' . esc_attr($link) . '">';
        echo '<p>Скопируйте ссылку и отправьте её Кристине в личной переписке. Она откроет её в своём MAX и нажмёт «Начать», если появится кнопка. Затем обновите эту страницу, чтобы проверить привязку.</p>';
    }
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="smile_max_setup">';
    wp_nonce_field('smile_max_setup');
    if (!empty($config['token']) && empty($config['recipient']) && ($config['expires'] ?? 0) <= time()) {
        submit_button('Получить новую ссылку для Кристины', 'secondary', 'renew', true, ['formnovalidate'=>true]);
    }
    echo '<label for="smile-max-token">Токен доступа</label><br><input id="smile-max-token" type="password" name="max_token" class="regular-text" autocomplete="off" maxlength="512" required>';
    submit_button(empty($config['token']) ? 'Сохранить токен' : 'Заменить токен');
    echo '</form></div>';
}

add_action('rest_api_init', static function () {
    register_rest_route('smile/v1', '/max-start', [
        'methods'=>'POST',
        'permission_callback'=>static function ($request) {
            $config = get_option('smile_max_bot', []);
            return !get_option('smile_preview_mode') && !smile_max_fixed_config() && !empty($config['id'])
                && hash_equals(smile_max_webhook_secret($config['id']), (string) $request->get_header('x-max-bot-api-secret'));
        },
        'callback'=>'smile_max_bind_chat',
    ]);
});

function smile_max_bind_chat($request) {
    global $wpdb;
    $config = get_option('smile_max_bot', []);
    $event = $request->get_json_params();
    $user = $event['user']['user_id'] ?? null;
    if (($event['update_type'] ?? '') !== 'bot_started' || !empty($event['user']['is_bot'])
        || !is_int($user) || $user < 1 || !empty($config['recipient']) || empty($config['invite'])
        || $config['expires'] < time() || !is_string($event['payload'] ?? null)
        || !hash_equals($config['invite'], $event['payload'])) return rest_ensure_response(['ok'=>true]);
    // Consume the invitation once, even if users open the same link concurrently.
    $bound = $config;
    $bound['recipient'] = (string) $user;
    unset($bound['invite'], $bound['expires']);
    $changed = $wpdb->update($wpdb->options, ['option_value'=>maybe_serialize($bound)],
        ['option_name'=>'smile_max_bot', 'option_value'=>maybe_serialize($config)]);
    if ($changed === false) return new WP_Error('smile_max_storage','Не удалось привязать чат.', ['status'=>503]);
    if ($changed) {
        wp_cache_delete('smile_max_bot', 'options');
        $token = smile_max_open_token($bound['token']);
        if ($token) {
            $response = smile_max_request('POST', '/messages?user_id=' . rawurlencode((string) $user), $token, [
                'text'=>'Проверка связи. Этот чат подключён к сайту фотосалона Smile. Сюда будут приходить уведомления о новых заказах.',
            ]);
            $status = (int) wp_remote_retrieve_response_code($response);
            if ($status < 200 || $status >= 300) error_log('Smile MAX: chat confirmation unconfirmed (HTTP ' . $status . ')');
        }
    }
    return rest_ensure_response(['ok'=>true]);
}
