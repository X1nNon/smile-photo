<?php
defined('ABSPATH') || exit;

function smile_catalog() {
    $saved = get_option('smile_catalog_v2');
    if (is_array($saved)) return $saved;
    return json_decode(file_get_contents(__DIR__ . '/site/catalog.json'), true);
}

function smile_price_rows($catalog) {
    foreach (['document' => 'documents', 'prints' => 'prints', 'copies' => 'copies', 'gifts' => 'gifts'] as $key => $page) {
        $multiple = in_array($key, ['copies','gifts'], true);
        foreach ($multiple ? $catalog[$key] : [$catalog[$key]] as $item) {
            $query = ['smile_page' => $page];
            if ($multiple) $query['service'] = $item['id'];
            echo '<li><a href="' . esc_url(add_query_arg($query, home_url('/'))) . '"><span>' . esc_html($item['title']) . '</span><strong>' . esc_html($item['price']) . '</strong></a></li>';
        }
    }
}

function smile_catalog_editor() {
    if (!current_user_can('manage_options')) wp_die('Нет доступа.', '', 403);
    $catalog = smile_catalog();
    $sections = ['document'=>'Фото на документы', 'prints'=>'Фотопечать','copies'=>'Копицентр','gifts'=>'Сувениры'];
    echo '<div class="wrap"><h1>Услуги и цены Smile</h1><p>Изменения появятся на страницах услуг и в общем прайсе после сохранения.</p>';
    if (isset($_GET['saved'])) echo '<div class="notice notice-success"><p>Прайс сохранён.</p></div>';
    echo '<form method="post" action="' . esc_url(admin_url('admin-post.php')) . '"><input type="hidden" name="action" value="smile_save_catalog">';
    wp_nonce_field('smile_save_catalog');
    echo '<input type="hidden" name="revision" value="' . esc_attr(hash('sha256', wp_json_encode($catalog))) . '">';
    foreach ($sections as $key=>$label) {
        $multiple = in_array($key, ['copies','gifts'], true);
        echo '<h2>' . esc_html($label) . '</h2>';
        $rows = $multiple ? $catalog[$key] : [$catalog[$key]];
        if ($multiple) $rows[] = ['id'=>'','title'=>'','detail'=>'','price'=>''];
        foreach ($rows as $index=>$row) {
            $prefix = 'catalog['.$key.']['.$index.']';
            echo '<fieldset class="card"><legend><strong>' . esc_html($row['title'] ?: 'Добавить услугу') . '</strong></legend>';
            echo '<input type="hidden" name="' . esc_attr($prefix.'[id]') . '" value="' . esc_attr($row['id']) . '">';
            foreach (['title'=>'Название','price'=>'Цена или диапазон с валютой','detail'=>'Описание'] as $field=>$caption) {
                echo '<p><label>' . esc_html($caption) . '<br>';
                $name=esc_attr($prefix.'['.$field.']');
                if ($field==='detail') echo '<textarea class="large-text" name="'.$name.'" maxlength="600" rows="2">'.esc_textarea($row[$field]).'</textarea>';
                else echo '<input class="regular-text" name="'.$name.'" maxlength="'.($field==='price'?80:150).'" value="'.esc_attr($row[$field]).'">';
                echo '</label></p>';
            }
            if ($multiple && $row['id']) echo '<label><input type="checkbox" name="'.esc_attr($prefix.'[remove]').'" value="1"> Удалить услугу</label>';
            echo '</fieldset>';
        }
    }
    submit_button('Сохранить прайс');
    echo '</form></div>';
}
add_action('admin_menu',function () {
    add_submenu_page('smile-orders','Услуги и цены','Услуги и цены','manage_options','smile-catalog','smile_catalog_editor');
}, 20);
add_action('admin_post_smile_save_catalog',function () {
    if (!current_user_can('manage_options')) wp_die('Нет доступа.', '',403);
    check_admin_referer('smile_save_catalog');
    $raw=wp_unslash($_POST['catalog'] ?? []);
    $current=smile_catalog();
    if (!hash_equals(hash('sha256', wp_json_encode($current)), (string) ($_POST['revision'] ?? ''))) {
        wp_die('Прайс изменился в другой вкладке. Откройте его заново перед сохранением.');
    }
    $next=[];
    foreach (['document','prints','copies','gifts'] as $key) {
        $multiple=in_array($key,['copies','gifts'],true);
        $rows=$raw[$key] ?? null;
        if (!is_array($rows) || count($rows)>60 || (!$multiple && count($rows)!==1)) wp_die('Проверьте состав раздела.');
        $known=array_column($multiple?$current[$key]:[$current[$key]],'id');
        $clean=[];
        foreach ($rows as $row) {
            if (!is_array($row)) wp_die('Проверьте строку прайса.');
            $id=sanitize_key($row['id'] ?? '');
            if ($multiple && !empty($row['remove'])) continue;
            $title=sanitize_text_field($row['title'] ?? '');
            $detail=sanitize_textarea_field($row['detail'] ?? '');
            $price=sanitize_text_field($row['price'] ?? '');
            if ($multiple && !$id && $title==='' && $detail==='' && $price==='') continue;
            if ($title==='' || $price==='' || $detail==='' || smile_order_length($title)>150 || smile_order_length($detail)>600 || smile_order_length($price)>80) wp_die('Заполните название, цену и описание. Вернитесь назад, чтобы внести исправления.');
            if ($id && !in_array($id,$known,true)) wp_die('Прайс изменился. Обновите страницу.');
            $id=$multiple ? ($id ?: wp_generate_uuid4()) : $key;
            if (isset($clean[$id])) wp_die('Услуга повторяется.');
            $clean[$id]=compact('id','title','detail','price');
        }
        $next[$key]=$multiple?array_values($clean):reset($clean);
    }
    update_option('smile_catalog_v2',$next,false);
    wp_safe_redirect(admin_url('admin.php?page=smile-catalog&saved=1'));exit;
});

// The plugin supplies the five public pages on the dedicated salon WordPress installation.
add_action('template_redirect',function () {
    if (is_admin() || wp_doing_ajax() || is_feed() || is_preview() || is_embed()) return;
    $page=isset($_GET['smile_page']) ? sanitize_key(wp_unslash($_GET['smile_page'])) : '';
    if (!$page && !is_front_page()) return;
    $page=$page ?: 'index';
    if (!in_array($page,['index','documents','prints','copies','gifts'],true)) return;
    $template=__DIR__.'/site/'.$page.'.php';
    if (!is_file($template)) return;
    $catalog=smile_catalog();
    $assets=plugin_dir_url(__FILE__).'site/';
    status_header(200);
    header('Content-Type: text/html; charset=UTF-8');
    include $template;
    exit;
},0);
