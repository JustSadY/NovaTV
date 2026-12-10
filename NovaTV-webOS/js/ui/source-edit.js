/*
 * NovaTV webOS — add / edit an IPTV source (port of Android SourceEditActivity).
 * Supports M3U URLs, local M3U files via FileReader (when the TV / browser provides a picker)
 * and direct M3U text paste (stored in localStorage with quota checking).
 */
(function (NV) {
    'use strict';

    var K = NV.keys;
    var MODES = ['url', 'file', 'text', 'xtream'];
    var MAX_FILE_BYTES = 4 * 1024 * 1024;

    function trim(s) {
        return String(s === undefined || s === null ? '' : s).replace(/^\s+|\s+$/g, '');
    }

    function formatSize(bytes) {
        if (bytes >= 1048576) return (bytes / 1048576).toFixed(1) + ' MB';
        if (bytes >= 1024) return Math.round(bytes / 1024) + ' KB';
        return bytes + ' B';
    }

    NV.sourceEditor = {
        /** source: existing source object or null for a new one. onClose() after closing. */
        open: function (source, prefill, onClose) {
            var editing = source && !source.builtin && !source.custom ? source : null;
            var builtin = source && source.builtin;
            var scrim = NV.el('div', 'form-screen'), form = NV.el('div', 'form');
            var fields = [], activeField = null, busy = false, layer, status, spinner;
            var mode = editing && editing.file ? 'file' : 'url';
            var pickedName = editing && editing.file ? (editing.fileName || 'Yerel M3U dosyası') : '';
            var pickedText = null;

            form.appendChild(NV.el('div', 'form-title', builtin ? 'Dahili liste' : (editing ? 'Kaynağı düzenle' : 'IPTV kaynağı ekle')));

            function addInput(label, value, hint, visibleFn) {
                var wrap = NV.el('div', 'field'), input = NV.el('input', 'text-input');
                var f;
                wrap.appendChild(NV.el('div', 'field-label', label));
                input.type = 'text';
                input.value = value || '';
                input.setAttribute('placeholder', hint || '');
                input.setAttribute('autocomplete', 'off');
                wrap.appendChild(input);
                form.appendChild(wrap);
                f = { kind: 'input', el: input, wrap: wrap, visible: visibleFn };
                fields.push(f);
                return f;
            }

            var nameField = addInput('Kaynak adı', editing ? editing.name : (prefill && prefill.name) || '', 'Örn. Ev IPTV');
            var nameIn = nameField.el;

            var typeWrap = NV.el('div', 'field');
            typeWrap.appendChild(NV.el('div', 'field-label', 'Kaynak türü'));
            var typeRow = typeWrap.appendChild(NV.el('div', 'type-row'));
            var typeUrlBtn = typeRow.appendChild(NV.ui.button('M3U URL', 'link', 'small'));
            var typeFileBtn = typeRow.appendChild(NV.ui.button('M3U dosyası', 'file', 'small'));
            var typeTextBtn = typeRow.appendChild(NV.ui.button('M3U metni', 'list', 'small'));
            var typeXtreamBtn = typeRow.appendChild(NV.ui.button('Xtream', 'live', 'small'));
            var typeBtns = [typeUrlBtn, typeFileBtn, typeTextBtn, typeXtreamBtn];
            var typeGroup = NV.ui.focusGroup(typeBtns);
            form.appendChild(typeWrap);
            var typeField = { kind: 'group', group: typeGroup, wrap: typeWrap };
            fields.push(typeField);

            var urlField = addInput(
                'M3U / M3U8 adresi',
                editing ? editing.url : (prefill && prefill.url) || '',
                'http://sunucu-adresi/playlist.m3u',
                function () { return mode === 'url'; }
            );
            var urlIn = urlField.el;

            var fileWrap = NV.el('div', 'field');
            fileWrap.appendChild(NV.el('div', 'field-label', 'Yerel M3U dosyası'));
            var fileRow = fileWrap.appendChild(NV.el('div', 'file-row'));
            var pickBtn = fileRow.appendChild(NV.ui.button('Dosya seç', 'folder', 'small'));
            var fileLabel = fileRow.appendChild(NV.el('span', 'file-name', pickedName || 'Dosya seçilmedi'));
            var fileInput = NV.el('input', 'file-input-hidden');
            fileInput.type = 'file';
            fileInput.setAttribute('accept', '.m3u,.m3u8,.txt,audio/x-mpegurl,application/vnd.apple.mpegurl,application/x-mpegurl,text/plain');
            fileWrap.appendChild(fileInput);
            fileWrap.appendChild(NV.el('div', 'field-hint', 'Desteklenen TV / tarayıcılarda .m3u veya .m3u8 seçin (en fazla 4 MB). Dosya penceresi açılmazsa “M3U metni” veya “Telefondan / Ağdan” kullanın.'));
            form.appendChild(fileWrap);
            var fileField = { kind: 'file', el: pickBtn, wrap: fileWrap, visible: function () { return mode === 'file'; } };
            fields.push(fileField);

            var textWrap = NV.el('div', 'field');
            textWrap.appendChild(NV.el('div', 'field-label', 'M3U içeriği'));
            var textIn = NV.el('textarea', 'text-input text-area');
            textIn.setAttribute('placeholder', '#EXTM3U\n#EXTINF:-1,Kanal\nhttps://sunucu-adresi/yayin.m3u8');
            textIn.setAttribute('autocomplete', 'off');
            textWrap.appendChild(textIn);
            form.appendChild(textWrap);
            var textField = { kind: 'input', el: textIn, wrap: textWrap, visible: function () { return mode === 'text'; } };
            fields.push(textField);

            var xtServerField = addInput('Xtream sunucusu', '', 'http://sunucu:8080', function () { return mode === 'xtream'; });
            var xtUserField = addInput('Kullanıcı adı', '', 'kullanici', function () { return mode === 'xtream'; });
            var xtPassField = addInput('Şifre', '', 'sifre', function () { return mode === 'xtream'; });
            xtPassField.el.type = 'password';

            var epgField = addInput('EPG (XMLTV) adresi — isteğe bağlı', editing ? editing.epgUrl : '', 'http://sunucu-adresi/epg.xml', function () { return mode !== 'xtream'; });
            var epgIn = epgField.el;

            var proxyRow = NV.el('div', 'field toggle-row');
            var proxyOn = editing ? !!editing.useProxy : false;
            proxyRow.appendChild(NV.el('div', 'field-label', 'Bu kaynağı proxy üzerinden yükle'));
            var proxyVal = proxyRow.appendChild(NV.el('div', 'toggle-value'));
            form.appendChild(proxyRow);
            var proxyField = { kind: 'toggle', el: proxyRow, wrap: proxyRow, visible: function () { return mode === 'url'; } };
            fields.push(proxyField);
            function renderProxy() {
                proxyVal.textContent = proxyOn ? 'Açık' : 'Kapalı';
                if (!NV.http.hasProxy()) proxyVal.textContent += ' (Ayarlar\'da proxy adresi tanımlı değil)';
            }
            renderProxy();

            var buttons = NV.el('div', 'form-buttons');
            var saveBtn = buttons.appendChild(NV.ui.button('Kaydet ve yükle', 'refresh'));
            var cancelBtn = buttons.appendChild(NV.ui.button('İptal'));
            var deleteBtn = buttons.appendChild(NV.ui.button('Sil', 'delete'));
            if (!editing) deleteBtn.style.display = 'none';
            spinner = buttons.appendChild(NV.el('div', 'spinner small hidden'));
            status = buttons.appendChild(NV.el('div', 'form-status'));
            form.appendChild(buttons);
            var btnGroup = NV.ui.focusGroup([saveBtn, cancelBtn, deleteBtn]);
            var buttonsField = { kind: 'buttons', group: btnGroup, wrap: buttons };
            fields.push(buttonsField);

            form.appendChild(NV.el('div', 'legal', 'NovaTV yalnızca kamu yayıncılarının (TRT, TBMM TV) resmi ve ücretsiz yayınlarını örnek olarak içerir; ücretli veya izinsiz yayın içermez. Yalnızca kullanım hakkına sahip olduğunuz bağlantıları ekleyin.'));
            scrim.appendChild(form);
            NV.$('layer-root').appendChild(scrim);

            function visibleFields() {
                var out = [], i;
                for (i = 0; i < fields.length; i++) {
                    if (!fields[i].visible || fields[i].visible()) out.push(fields[i]);
                }
                return out;
            }

            function blurInputs() {
                var i;
                for (i = 0; i < fields.length; i++) if (fields[i].kind === 'input') fields[i].el.blur();
            }

            function setMode(nextMode) {
                var i;
                mode = nextMode;
                typeGroup.set(MODES.indexOf(mode));
                for (i = 0; i < typeBtns.length; i++) {
                    if (MODES[i] === mode) typeBtns[i].classList.add('selected');
                    else typeBtns[i].classList.remove('selected');
                }
                status.textContent = '';
                render();
            }

            function render() {
                var i, f, shown;
                for (i = 0; i < fields.length; i++) {
                    f = fields[i];
                    shown = !f.visible || f.visible();
                    NV.show(f.wrap, shown);
                    if (f.kind === 'buttons' || f.kind === 'group') f.group.setActive(shown && f === activeField);
                    else if (shown && f === activeField) f.el.classList.add('focused');
                    else f.el.classList.remove('focused');
                }
            }

            function focusField(f) {
                blurInputs();
                activeField = f;
                render();
            }

            function moveFocus(delta) {
                var vis = visibleFields(), idx = vis.indexOf(activeField), next;
                if (idx < 0) idx = 0;
                next = idx + delta;
                if (next >= 0 && next < vis.length) focusField(vis[next]);
            }

            function openFilePicker() {
                if (busy) return;
                if (typeof window.FileReader !== 'function') {
                    status.textContent = 'Bu tarayıcı yerel dosya okumayı desteklemiyor; “M3U metni” veya “Telefondan / Ağdan” kullanın.';
                    return;
                }
                fileInput.value = '';
                try {
                    fileInput.click();
                } catch (e) {
                    status.textContent = 'Dosya penceresi açılamadı; “M3U metni” veya “Telefondan / Ağdan” kullanın.';
                }
            }

            fileInput.addEventListener('change', function () {
                var file = fileInput.files && fileInput.files[0], reader;
                if (!file) return;
                if (file.size > MAX_FILE_BYTES) {
                    status.textContent = 'Dosya çok büyük (en fazla 4 MB).';
                    return;
                }
                reader = new window.FileReader();
                reader.onload = function () {
                    pickedName = file.name || 'liste.m3u';
                    pickedText = String(reader.result || '');
                    fileLabel.textContent = pickedName + ' (' + formatSize(file.size) + ')';
                    status.textContent = '';
                    if (!trim(nameIn.value)) nameIn.value = pickedName.replace(/\.[^.]+$/, '') || pickedName;
                    btnGroup.set(0);
                    focusField(buttonsField);
                };
                reader.onerror = function () {
                    status.textContent = 'Dosya okunamadı.';
                };
                reader.readAsText(file, 'utf-8');
            }, false);

            typeUrlBtn.addEventListener('click', function () { focusField(typeField); setMode('url'); }, false);
            typeFileBtn.addEventListener('click', function () { focusField(typeField); setMode('file'); }, false);
            typeTextBtn.addEventListener('click', function () { focusField(typeField); setMode('text'); }, false);
            typeXtreamBtn.addEventListener('click', function () { focusField(typeField); setMode('xtream'); }, false);
            pickBtn.addEventListener('click', function () { focusField(fileField); openFilePicker(); }, false);
            proxyRow.addEventListener('click', function () { focusField(proxyField); proxyOn = !proxyOn; renderProxy(); }, false);
            saveBtn.addEventListener('click', function () { save(); }, false);
            cancelBtn.addEventListener('click', function () { closeForm(); }, false);
            deleteBtn.addEventListener('click', function () { confirmDelete(); }, false);

            function closeForm() {
                blurInputs();
                if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
                NV.input.remove(layer);
                if (onClose) onClose();
            }

            function setBusy(b, message) {
                busy = b;
                NV.show(spinner, b);
                status.textContent = message || '';
                saveBtn.classList[b ? 'add' : 'remove']('disabled');
            }

            function confirmDelete() {
                if (!editing) return;
                NV.dialog.confirm('Kaynağı sil', '“' + editing.name + '” kaynağı ve kanalları silinsin mi?', 'Sil', 'İptal', function () {
                    NV.channels.deleteSource(editing.id);
                    closeForm();
                });
            }

            function finishImport(draft) {
                setBusy(true, draft.file ? 'Liste okunuyor ve kaydediliyor…' : 'Liste indiriliyor ve işleniyor…');
                NV.channels.importSource(draft, function (err, count) {
                    setBusy(false, '');
                    if (!err) {
                        NV.ui.osd(count + ' kanal yüklendi');
                        closeForm();
                        return;
                    }
                    if (draft.file) {
                        status.textContent = err.message;
                        return;
                    }
                    NV.dialog.confirm('Liste yüklenemedi', err.message + '\n\nKaynak yine de kaydedilsin mi? Daha sonra yenileyebilirsiniz.',
                        'Yine de kaydet', 'İptal', function () {
                            NV.channels.saveSourceOnly(draft, err.message);
                            closeForm();
                        });
                });
            }

            function save() {
                var url, name = trim(nameIn.value), epg = trim(epgIn.value), raw, draft;
                if (busy) return;
                draft = editing ? NV.copy(editing) : { enabled: true };
                draft.epgUrl = epg;

                if (mode === 'xtream') {
                    var xt = NV.m3u.xtreamUrls(xtServerField.el.value, xtUserField.el.value, xtPassField.el.value, 'm3u8');
                    if (!xt) {
                        status.textContent = 'Sunucu, kullanıcı adı ve şifre gerekli.';
                        focusField(!trim(xtServerField.el.value) ? xtServerField : (!trim(xtUserField.el.value) ? xtUserField : xtPassField));
                        return;
                    }
                    draft.name = name || xt.defaultName;
                    draft.url = xt.playlistUrl;
                    draft.epgUrl = xt.epgUrl;
                    draft.useProxy = false;
                    delete draft.file;
                    delete draft.fileName;
                    delete draft.m3uText;
                    finishImport(draft);
                    return;
                }

                if (mode === 'url') {
                    url = trim(urlIn.value);
                    if (!/^https?:\/\/.{4,}/i.test(url)) {
                        status.textContent = 'Lütfen geçerli bir http(s) adresi girin.';
                        focusField(urlField);
                        return;
                    }
                    draft.name = name || url.replace(/^https?:\/\//i, '').split('/')[0] || 'IPTV Listesi';
                    draft.url = url;
                    draft.useProxy = proxyOn;
                    delete draft.file;
                    delete draft.fileName;
                    delete draft.m3uText;
                    finishImport(draft);
                    return;
                }

                if (mode === 'file') {
                    if (pickedText === null) {
                        if (editing && editing.file) {
                            draft.name = name || editing.name;
                            NV.channels.saveSourceOnly(draft, editing.lastError || '');
                            NV.ui.osd('Kaynak güncellendi');
                            closeForm();
                            return;
                        }
                        status.textContent = 'Lütfen bir M3U dosyası seçin.';
                        focusField(fileField);
                        return;
                    }
                    draft.name = name || pickedName.replace(/\.[^.]+$/, '') || 'M3U Listesi';
                    draft.url = '';
                    draft.useProxy = false;
                    draft.fetchViaProxy = false;
                    draft.file = true;
                    draft.fileName = pickedName || 'liste.m3u';
                    draft.m3uText = pickedText;
                    finishImport(draft);
                    return;
                }

                raw = String(textIn.value || '');
                if (!raw.replace(/\s+/g, '')) {
                    status.textContent = 'Lütfen M3U içeriğini yapıştırın.';
                    focusField(textField);
                    return;
                }
                if (raw.length > MAX_FILE_BYTES) {
                    status.textContent = 'İçerik çok büyük (en fazla 4 MB).';
                    focusField(textField);
                    return;
                }
                draft.name = name || 'M3U Listesi';
                draft.url = '';
                draft.useProxy = false;
                draft.fetchViaProxy = false;
                draft.file = true;
                draft.fileName = draft.name + '.m3u';
                draft.m3uText = raw;
                finishImport(draft);
            }

            function activate() {
                var f = activeField;
                if (f.kind === 'input') {
                    f.el.focus(); // opens the webOS on-screen keyboard
                } else if (f.kind === 'group') {
                    setMode(MODES[typeGroup.index]);
                } else if (f.kind === 'file') {
                    openFilePicker();
                } else if (f.kind === 'toggle') {
                    proxyOn = !proxyOn;
                    renderProxy();
                } else if (btnGroup.index === 0) {
                    save();
                } else if (btnGroup.index === 1) {
                    closeForm();
                } else {
                    confirmDelete();
                }
            }

            layer = {
                closable: true,
                onBack: closeForm,
                handleKey: function (code) {
                    var f = activeField;
                    if (code === K.UP) { moveFocus(-1); return true; }
                    if (code === K.DOWN) { moveFocus(1); return true; }
                    if ((f.kind === 'buttons' || f.kind === 'group') && (code === K.LEFT || code === K.RIGHT)) {
                        f.group.move(code === K.LEFT ? -1 : 1);
                        return true;
                    }
                    if (code === K.OK) {
                        if (f.kind === 'input' && document.activeElement === f.el) {
                            moveFocus(1); // keyboard "Enter": go to the next field
                        } else {
                            activate();
                        }
                        return true;
                    }
                    return f.kind !== 'input';
                }
            };
            NV.input.push(layer);
            activeField = (editing || (prefill && prefill.url)) ? buttonsField : nameField;
            setMode(mode);
        }
    };
}(NV));
