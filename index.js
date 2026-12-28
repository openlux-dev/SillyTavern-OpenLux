/**
 * OpenLux provider extension for SillyTavern.
 *
 * Adds "OpenLux" to the Chat Completion source list, in the "Custom Providers" group.
 * Under the hood it is a Custom (OpenAI-compatible) connection to https://api.openlux.ai/v1 with the
 * defaults filled in. The extension only describes the connection: it never connects on its own and
 * never stores or reads a key. The key is entered in SillyTavern's own key field and kept in
 * SillyTavern's secret storage.
 *
 * Based on the SillyTavern provider extension example (https://github.com/SillyTavern/Extension-ProviderExample),
 * AGPL-3.0.
 */

// Types from SillyTavern. They resolve when this folder sits in SillyTavern's
// public/scripts/extensions/third-party/ folder and are comments only.
/** @typedef {import('../../../custom-providers.js').CustomProviderDefaults} CustomProviderDefaults */
/** @typedef {import('../../../custom-providers.js').ModelSetup} ModelSetup */
/** @typedef {import('../../../custom-providers.js').AuthPolicy} AuthPolicy */
/** @typedef {import('../../../custom-providers.js').CustomProviderControls} CustomProviderControls */
/** @typedef {import('../../../custom-providers.js').Registration} Registration */

// ===== 1: identity ==========================================================
// Saved connections refer to this id. Never change it after release.
const PROVIDER_ID = 'openlux';
const PROVIDER_LABEL = 'OpenLux';

// ===== 2: connection ========================================================
const API_ROOT = 'https://api.openlux.ai/v1';

/** @type {CustomProviderDefaults} */
const CONNECTION = {
    custom_url: API_ROOT,
    custom_model: '',
    custom_include_headers: '',
    custom_exclude_body: '',
    custom_include_body: '',
    custom_prompt_post_processing: '',
};

// ===== 3: models, key and links =============================================
/** @type {ModelSetup} */
const MODELS = {
    // After connecting, the list is read from https://api.openlux.ai/v1/models.
    mode: 'discover',
    // Offered before the first connection. The full list replaces them once connected.
    suggestions: [
        { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
        { id: 'gpt-6.3-astra', label: 'GPT-6.3 Astra' },
        { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro' },
        { id: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
    ],
};

// OpenLux takes the key as "Authorization: Bearer <key>".
/** @type {AuthPolicy} */
const AUTH = { mode: 'bearer', required: true };

const REPOSITORY_URL = 'https://github.com/openlux-dev/SillyTavern-OpenLux';

const LINKS = {
    documentationUrl: `${REPOSITORY_URL}#readme`,
    supportUrl: `${REPOSITORY_URL}/issues`,
    note: 'Create an API key in the OpenLux console (openlux.ai > Console > API Keys), paste it below and click Connect.',
};

// ===== 4: which SillyTavern settings are shown ==============================
// OpenLux forwards the standard Chat Completion parameters, so nothing is hidden.
/** @type {CustomProviderControls} */
const CONTROLS = {
    hide: [],
    show: [],
};

// ===== 5: model list filter =================================================
// OpenLux's /v1/models lists every model on the platform, including image, video, speech and
// embedding models that cannot answer a chat. Each entry says which API formats it supports
// (supported_endpoint_types) and what kind of model it is (model_type). With the default
// "Chat models only" setting, the model dropdown keeps only chat models that speak the
// OpenAI Chat Completions format.
const CHAT_MODEL_TYPES = new Set(['对话', 'chat']);

/**
 * Whether a model from OpenLux's /v1/models can be used in a Chat Completion connection.
 * Entries without the OpenLux fields are kept, so an unexpected response never empties the list.
 * @param {any} model One entry of the model list
 * @returns {boolean}
 */
export function isChatModel(model) {
    const endpointTypes = model?.supported_endpoint_types;
    if (!Array.isArray(endpointTypes)) {
        return true;
    }
    if (!endpointTypes.includes('openai')) {
        return false;
    }
    const kind = String(model.model_type ?? '').trim().toLowerCase();
    return !kind || CHAT_MODEL_TYPES.has(kind);
}

// ===== 6: own settings ======================================================
const DEFAULT_SETTINGS = {
    modelList: 'chat',
};

const OWN_INPUTS = [
    {
        key: 'modelList',
        label: 'Model list',
        options: [
            { value: 'chat', label: 'Chat models only' },
            { value: 'all', label: 'All models' },
        ],
    },
];

// ===== Implementation =======================================================

const SETTINGS_KEY = `provider_${PROVIDER_ID}`;
const LOG_PREFIX = `[Provider: ${PROVIDER_LABEL}]`;
// SillyTavern fills these with the models it read from /v1/models: the dropdown and its datalist twin.
const MODEL_SELECTORS = ['#model_custom_select', '#model_custom_select_fill'];
/** @type {Registration|null} */
let registration = null;
/** @type {MutationObserver|null} */
let modelObserver = null;
/** SillyTavern's Chat Completion module, which holds the model list it fetched. Loaded on activation. */
let chatCompletionModule = null;

/** Reads this extension's saved settings, filling in defaults. */
function getSettings() {
    const { extensionSettings } = SillyTavern.getContext();
    const saved = extensionSettings[SETTINGS_KEY] ??= {};
    Object.assign(saved, { ...DEFAULT_SETTINGS, ...saved });
    return saved;
}

/** Whether OpenLux is the connection that is selected right now. */
function isActive() {
    return Boolean(registration) && SillyTavern.getContext().customProviders.active() === registration.id;
}

/**
 * Removes non-chat models from SillyTavern's model dropdown while OpenLux is selected.
 * SillyTavern keeps the full /v1/models answer, with OpenLux's fields, in its model list; the dropdown is
 * built from it. Nothing is fetched here and no SillyTavern function is replaced: the extension only
 * takes options out of the dropdown after SillyTavern filled it. The model in use is never removed.
 * If the model list is unavailable or has no OpenLux fields, the dropdown is left as it is.
 */
function pruneModelOptions() {
    if (!isActive() || getSettings().modelList !== 'chat') {
        return;
    }
    const models = chatCompletionModule?.model_list;
    if (!Array.isArray(models) || models.length === 0) {
        return;
    }
    const hidden = new Set(models.filter(model => !isChatModel(model)).map(model => model.id));
    if (hidden.size === 0 || hidden.size === models.length) {
        return;
    }
    const inUse = SillyTavern.getContext().chatCompletionSettings?.custom_model;
    for (const selector of MODEL_SELECTORS) {
        const list = document.querySelector(selector);
        for (const option of Array.from(list?.querySelectorAll('option') ?? [])) {
            if (option.value && option.value !== inUse && hidden.has(option.value)) {
                option.remove();
            }
        }
    }
}

/** Prunes the dropdown again whenever SillyTavern rebuilds it, for example after Connect. */
function watchModelOptions() {
    if (modelObserver) {
        return;
    }
    modelObserver = new MutationObserver(pruneModelOptions);
    for (const selector of MODEL_SELECTORS) {
        const list = document.querySelector(selector);
        if (list) {
            modelObserver.observe(list, { childList: true });
        }
    }
    pruneModelOptions();
}

function unwatchModelOptions() {
    modelObserver?.disconnect();
    modelObserver = null;
}

/** Puts the extension's own inputs into the provider card while OpenLux is selected. */
function renderOwnInputs() {
    const slot = document.getElementById('custom_provider_extension_settings');
    if (!slot || !isActive() || slot.childElementCount) {
        return;
    }

    const settings = getSettings();
    for (const input of OWN_INPUTS) {
        const label = document.createElement('label');
        label.textContent = input.label;
        const select = document.createElement('select');
        select.className = 'text_pole';
        for (const option of input.options) {
            select.add(new Option(option.label, option.value));
        }
        select.value = settings[input.key];
        select.addEventListener('change', () => {
            settings[input.key] = select.value;
            SillyTavern.getContext().saveSettingsDebounced();
        });
        label.append(select);
        slot.append(label);
    }
    const hint = document.createElement('small');
    hint.textContent = 'Changes apply the next time you click Connect.';
    slot.append(hint);
}

/** Runs on "activate" and "enable". Registering twice is harmless. */
export function onActivate() {
    if (registration) {
        return;
    }

    const { customProviders, eventSource, eventTypes } = SillyTavern.getContext();
    if (!customProviders || customProviders.apiVersion !== 1) {
        console.warn(`${LOG_PREFIX} This SillyTavern version does not support Custom providers (API version 1). Update to SillyTavern 1.20.0 or newer.`);
        return;
    }

    try {
        registration = customProviders.register(PROVIDER_ID, {
            label: PROVIDER_LABEL,
            defaults: CONNECTION,
            models: MODELS,
            auth: AUTH,
            controls: CONTROLS,
            ...LINKS,
        });
    } catch (error) {
        console.error(`${LOG_PREFIX} Could not register the provider:`, error);
        return;
    }

    // Loaded lazily, so a future SillyTavern that moves this module only loses the filter, not the provider.
    import('../../../openai.js')
        .then(module => { chatCompletionModule = module; pruneModelOptions(); })
        .catch(error => console.warn(`${LOG_PREFIX} Model list filter unavailable:`, error));

    watchModelOptions();
    eventSource.on(eventTypes.CUSTOM_CONNECTION_CHANGED, renderOwnInputs);
    eventSource.on(eventTypes.CHATCOMPLETION_SOURCE_CHANGED, renderOwnInputs);
    renderOwnInputs();
}

/** Runs on "disable", "delete" and "clean". Saved OpenLux connections keep working without the extension. */
export function onDisable() {
    if (!registration) {
        return;
    }

    const { eventSource, eventTypes } = SillyTavern.getContext();
    eventSource.removeListener(eventTypes.CUSTOM_CONNECTION_CHANGED, renderOwnInputs);
    eventSource.removeListener(eventTypes.CHATCOMPLETION_SOURCE_CHANGED, renderOwnInputs);
    unwatchModelOptions();
    registration.unregister();
    registration = null;
    document.getElementById('custom_provider_extension_settings')?.replaceChildren();
}
