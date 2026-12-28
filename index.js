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
const STATUS_PATH = '/api/backends/chat-completions/status';
/** @type {Registration|null} */
let registration = null;
/** @type {typeof fetch|null} */
let nativeFetch = null;
/** @type {typeof fetch|null} */
let filteringFetch = null;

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

/** Normalizes an API root for comparison: lower-case host, no trailing slash. */
function sameRoot(url) {
    try {
        const parsed = new URL(String(url));
        const root = new URL(API_ROOT);
        return parsed.origin === root.origin && parsed.pathname.replace(/\/+$/, '') === root.pathname.replace(/\/+$/, '');
    } catch {
        return false;
    }
}

/**
 * Whether a fetch call is SillyTavern's model list request for the OpenLux connection.
 * @param {RequestInfo|URL} input
 * @param {RequestInit} [init]
 */
function isOpenLuxStatusRequest(input, init) {
    if (!isActive() || getSettings().modelList !== 'chat') {
        return false;
    }
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input?.url;
    if (typeof url !== 'string' || new URL(url, window.location.href).pathname !== STATUS_PATH) {
        return false;
    }
    if (typeof init?.body !== 'string') {
        return false;
    }
    const body = JSON.parse(init.body);
    return body?.chat_completion_source === 'custom' && sameRoot(body.custom_url);
}

/**
 * Returns a copy of the status response with only chat models in its list.
 * Falls back to the original response whenever the body is not the expected shape.
 * @param {Response} response
 * @returns {Promise<Response>}
 */
async function filterStatusResponse(response) {
    if (!response.ok) {
        return response;
    }
    const data = await response.clone().json();
    if (!Array.isArray(data?.data)) {
        return response;
    }
    const chatModels = data.data.filter(isChatModel);
    if (chatModels.length === 0) {
        return response;
    }
    const headers = new Headers(response.headers);
    headers.delete('content-length');
    return new Response(JSON.stringify({ ...data, data: chatModels }), {
        status: response.status,
        statusText: response.statusText,
        headers,
    });
}

/**
 * SillyTavern has no hook for the model list, so the list request is wrapped while the extension is enabled.
 * Only the model list request of the selected OpenLux connection is changed; every other request passes through
 * untouched, and any error returns the original response.
 */
function installModelFilter() {
    if (filteringFetch) {
        return;
    }
    nativeFetch = window.fetch;
    const original = nativeFetch;
    filteringFetch = async function (input, init) {
        const response = await original.call(this, input, init);
        try {
            if (registration && isOpenLuxStatusRequest(input, init)) {
                return await filterStatusResponse(response);
            }
        } catch (error) {
            console.warn(`${LOG_PREFIX} Model list left unfiltered:`, error);
        }
        return response;
    };
    window.fetch = filteringFetch;
}

/** Restores fetch if nothing else wrapped it in the meantime. Otherwise the wrapper stays inert (no registration). */
function removeModelFilter() {
    if (filteringFetch && window.fetch === filteringFetch && nativeFetch) {
        window.fetch = nativeFetch;
        filteringFetch = null;
        nativeFetch = null;
    }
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

    installModelFilter();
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
    registration.unregister();
    registration = null;
    removeModelFilter();
    document.getElementById('custom_provider_extension_settings')?.replaceChildren();
}
