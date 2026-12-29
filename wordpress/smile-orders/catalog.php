<?php
defined('ABSPATH') || exit;

function smile_catalog() {
    $defaults = json_decode(file_get_contents(__DIR__ . '/site/catalog.json'), true);
    $saved = get_option('smile_catalog_v2');
    if (!is_array($saved)) return $defaults;
    if (!isset($saved['tariffs'])) {
        $saved['tariffs'] = $defaults['tariffs'];
        if (!in_array('laminate', array_column($saved['copies'],'id'), true)) {
            $saved['copies'][] = $defaults['copies'][1];
        }
        foreach ($saved['gifts'] as &$gift) {
            if ($gift['id'] === 'shirt') $gift['detail'] = str_replace('от А6 до А3','от А5 до А3',$gift['detail']);
        }
        unset($gift);
    }
    // Merge new sections without replacing the salon's saved price list.
    foreach (['cards','retouch'] as $key) {
        $saved[$key] = $saved[$key] ?? $defaults[$key];
        $saved['tariffs'][$key] = $saved['tariffs'][$key] ?? $defaults['tariffs'][$key];
    }
    // Older price lists include a final column for the discontinued eight-print set.
    $documentTariff = &$saved['tariffs']['document'];
    if ($documentTariff['steps'] === [4, 6, 8]) {
        $documentTariff['steps'] = $defaults['tariffs']['document']['steps'];
        foreach ($documentTariff['variants'] as $name => $rates) {
            $documentTariff['variants'][$name] = array_slice($rates, 0, count($documentTariff['steps']));
        }
    }
    $documentTariff['variants'] += $defaults['tariffs']['document']['variants'];
    unset($documentTariff);
    foreach (['fixed','extras'] as $key) {
        $saved['tariffs']['document'][$key] = ($saved['tariffs']['document'][$key] ?? []) + $defaults['tariffs']['document'][$key];
    }
    foreach ($saved['gifts'] as &$gift) {
        if ($gift['id'] === 'mug' && $gift['detail'] === 'Печать вашего фото или рисунка на керамической кружке 330 мл. Можно выбрать белую кружку или «хамелеон».') {
            $gift['detail'] = $defaults['gifts'][0]['detail'];
        }
    }
    unset($gift);
    $saved['document_minimum'] = $defaults['document_minimum'];
    $saved['document_sets'] = array_replace_recursive($defaults['document_sets'], $saved['document_sets'] ?? []);
    foreach ($saved['document_sets'] as $document => $counts) {
        foreach ($counts as $mode => $count) {
            if ($count !== null && $count < $saved['document_minimum']) $saved['document_sets'][$document][$mode] = null;
        }
    }
    foreach ($saved['copies'] as &$copy) {
        if ($copy['id'] !== 'copy') continue;
        $print = $defaults['copies'][0];
        if ($copy['title'] === 'Копирование А4') $copy['title'] = $print['title'];
        if ($copy['detail'] === 'Чёрно-белые и цветные копии, с одной или с двух сторон листа.') $copy['detail'] = $print['detail'];
    }
    unset($copy);
    foreach (['document','prints','cards','retouch'] as $key) smile_set_price_range($saved[$key], $saved['tariffs']);
    foreach (['copies','gifts'] as $key) {
        foreach ($saved[$key] as &$item) smile_set_price_range($item, $saved['tariffs']);
        unset($item);
    }
    return $saved;
}

function smile_document_pack_available($details, $tariff) {
    $fields = array_column($details, 1, 0);
    // File-only orders and older orders without an exact print count have no pack to check.
    if (!preg_match('/^(\d+)\b/u', $fields['В одном комплекте'] ?? '', $match)) return true;
    $column = array_search((int)$match[1], $tariff['steps'], true);
    return $column !== false && isset($tariff['variants'][$fields['Документ'] ?? ''][$column]);
}

function smile_set_price_range(&$item, $tariffs) {
    $table = $tariffs[$item['id']] ?? null;
    if (!$table) return;
    $prices = array_merge(...array_values($table['variants']));
    if (in_array($item['id'], ['cards','retouch'], true)) {
        $item['price'] = 'от '.number_format(min($prices),0,',',' ').' ₽';
        return;
    }
    $fixed = array_values($table['fixed'] ?? []);
    $low = min(array_merge($prices, $fixed));
    $high = max(array_merge([max($prices) + array_sum($table['extras'] ?? [])], $fixed));
    $item['price'] = number_format($low,0,',',' ') . ($low === $high ? '' : '–'.number_format($high,0,',',' ')) . ' ₽';
}

function smile_tariff_fields($id, $table) {
    if ($id === 'cards') echo '<p>Цены печати за весь тираж в рублях. Макет оплачивается один раз, ламинация за каждую визитку.</p>';
    if ($id === 'retouch') echo '<p>Для услуг с пометкой «от» укажите начальную цену. Итог согласуется после просмотра фото.</p>';
    echo '<div style="overflow-x:auto"><table class="widefat"><thead><tr><th>Вариант</th>';
    foreach ($table['steps'] as $i=>$step) {
        $end = ($table['steps'][$i+1] ?? 0) - 1;
        $caption = $id === 'document' ? $step.' фото' : 'От '.$step.' шт.';
        if ($id === 'cards') $caption = $step.' шт.';
        if ($id === 'retouch') $caption = '₽ за фото';
        if (isset($table['cap'])) $caption = $step.'–'.($end > 0 ? $end : $table['cap']).' шт.';
        echo '<th>'.esc_html($caption).'</th>';
    }
    echo '</tr></thead><tbody>';
    foreach ($table['variants'] as $name=>$rates) {
        $estimated = in_array($name, $table['estimates'] ?? [], true);
        echo '<tr><th scope="row">'.esc_html($name).'</th>';
        foreach ($table['steps'] as $i=>$step) {
            if (!isset($rates[$i])) {
                echo '<td>Нет комплекта</td>';
                continue;
            }
            $rate = $rates[$i];
            $field = 'tariffs['.$id.'][variants]['.$name.']['.$i.']';
            echo '<td>'.($estimated ? 'от ' : '').'<input class="small-text" type="number" required min="1" max="999999" aria-label="'.esc_attr($name.' · '.$table['steps'][$i]).'" name="'.esc_attr($field).'" value="'.(int)$rate.'"></td>';
        }
        echo '</tr>';
    }
    echo '</tbody></table></div>';
    foreach (['extras','fixed'] as $key) {
        if ($id === 'cards') echo '<h3>'.($key === 'extras' ? 'Ламинация за одну визитку' : 'Разработка макета за тираж').'</h3>';
        foreach ($table[$key] ?? [] as $name=>$rate) {
            echo '<p><label>'.esc_html($name).' (₽) <input type="number" class="small-text" required min="1" max="999999" name="'.esc_attr('tariffs['.$id.']['.$key.']['.$name.']').'" value="'.(int)$rate.'"></label></p>';
        }
    }
}

function smile_catalog_editor() {
    if (!current_user_can('manage_options')) wp_die('Нет доступа.', '', 403);
    $catalog = smile_catalog();
    $sections = ['document'=>'Фото на документы', 'prints'=>'Фотопечать','copies'=>'Копицентр','gifts'=>'Сувениры','cards'=>'Визитки','retouch'=>'Ретушь и восстановление фотографий'];
    echo '<div class="wrap"><h1>Услуги и цены Smile</h1><p>Изменения появятся в каталоге и на страницах услуг после сохранения.</p>';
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
                if ($field === 'price' && isset($catalog['tariffs'][$row['id']])) continue;
                echo '<p><label>' . esc_html($caption) . '<br>';
                $name=esc_attr($prefix.'['.$field.']');
                if ($field==='detail') echo '<textarea class="large-text" name="'.$name.'" maxlength="600" rows="2">'.esc_textarea($row[$field]).'</textarea>';
                else echo '<input class="regular-text" name="'.$name.'" maxlength="'.($field==='price'?80:150).'" value="'.esc_attr($row[$field]).'">';
                echo '</label></p>';
            }
            if (isset($catalog['tariffs'][$row['id']])) smile_tariff_fields($row['id'], $catalog['tariffs'][$row['id']]);
            if ($key === 'document' && array_diff_key($catalog['document_sets'], $catalog['tariffs']['document']['variants'])) {
                $minimum = (int)$catalog['document_minimum'];
                echo '<h3>Отпечатков в одном комплекте</h3><p>Укажите точное количество или оставьте поле пустым. Тогда клиент увидит «от '.$minimum.' фотографий».</p>';
                echo '<table class="widefat"><thead><tr><th>Документ</th><th>Отпечатки</th><th>Отпечатки + файл</th></tr></thead><tbody>';
                foreach ($catalog['document_sets'] as $document => $counts) {
                    if (isset($catalog['tariffs']['document']['variants'][$document])) continue;
                    echo '<tr><th scope="row">'.esc_html($document).'</th>';
                    foreach (['print'=>'Отпечатки','both'=>'Отпечатки + файл'] as $mode=>$caption) {
                        echo '<td><input class="small-text" type="number" min="'.$minimum.'" max="999" step="1" aria-label="'.esc_attr($document.' · '.$caption).'" name="'.esc_attr('document_sets['.$document.']['.$mode.']').'" value="'.esc_attr($counts[$mode] ?? '').'"></td>';
                    }
                    echo '</tr>';
                }
                echo '</tbody></table>';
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
    $next['tariffs'] = $current['tariffs'];
    $submitted_rates = wp_unslash($_POST['tariffs'] ?? []);
    foreach (['document','prints','copies','gifts','cards','retouch'] as $key) {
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
            if (isset($next['tariffs'][$id])) {
                $table = &$next['tariffs'][$id];
                $input = $submitted_rates[$id] ?? [];
                $read_rate = static function($value) {
                    if (!is_string($value) || !preg_match('/^[1-9][0-9]{0,5}$/D',$value)) wp_die('Проверьте цены в таблице тиражей.');
                    return (int)$value;
                };
                foreach ($table['variants'] as $name=>$rates) {
                    foreach ($rates as $i=>$unused) $table['variants'][$name][$i] = $read_rate($input['variants'][$name][$i] ?? null);
                }
                foreach (['extras','fixed'] as $keyRate) {
                    foreach ($table[$keyRate] ?? [] as $name=>$unused) $table[$keyRate][$name] = $read_rate($input[$keyRate][$name] ?? null);
                }
                unset($table);
                $range = ['id'=>$id];
                smile_set_price_range($range, $next['tariffs']);
                $price = $range['price'];
            }
            if ($multiple && !$id && $title==='' && $detail==='' && $price==='') continue;
            if ($title==='' || $price==='' || $detail==='' || smile_order_length($title)>150 || smile_order_length($detail)>600 || smile_order_length($price)>80) wp_die('Заполните название, цену и описание. Вернитесь назад, чтобы внести исправления.');
            if ($id && !in_array($id,$known,true)) wp_die('Прайс изменился. Обновите страницу.');
            $id=$multiple ? ($id ?: wp_generate_uuid4()) : $key;
            if (isset($clean[$id])) wp_die('Услуга повторяется.');
            $clean[$id]=compact('id','title','detail','price');
        }
        $next[$key]=$multiple?array_values($clean):reset($clean);
    }
    $next['document_sets'] = $current['document_sets'];
    $submitted = wp_unslash($_POST['document_sets'] ?? []);
    foreach ($current['document_sets'] as $document => $counts) {
        foreach (['print','both'] as $mode) {
            $value = $submitted[$document][$mode] ?? null;
            if ($value === null) continue;
            if (!is_string($value) || ($value !== '' && (!preg_match('/^[1-9][0-9]{0,2}$/D', $value) || (int)$value < $current['document_minimum']))) {
                wp_die('Укажите число отпечатков от '.(int)$current['document_minimum'].' до 999 или оставьте поле пустым.');
            }
            $next['document_sets'][$document][$mode] = $value === '' ? null : (int)$value;
        }
    }
    update_option('smile_catalog_v2',$next,false);
    wp_safe_redirect(admin_url('admin.php?page=smile-catalog&saved=1'));exit;
});

// The plugin supplies the public pages on the dedicated salon WordPress installation.
add_action('template_redirect',function () {
    if (is_admin() || wp_doing_ajax() || is_feed() || is_preview() || is_embed()) return;
    $page=isset($_GET['smile_page']) ? sanitize_key(wp_unslash($_GET['smile_page'])) : '';
    if (!$page && !is_front_page()) return;
    $page=$page ?: 'index';
    if (!in_array($page,['index','documents','prints','copies','gifts','cards','retouch','privacy','consent'],true)) return;
    $template=__DIR__.'/site/'.$page.'.php';
    if (!is_file($template)) return;
    $catalog=smile_catalog();
    $assets=plugin_dir_url(__FILE__).'site/';
    status_header(200);
    header('Content-Type: text/html; charset=UTF-8');
    include $template;
    exit;
},0);
