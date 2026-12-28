# OpenLux for SillyTavern

Adds **OpenLux** to SillyTavern's Chat Completion sources.

[OpenLux](https://www.openlux.ai) is an AI model gateway: one API key and one OpenAI-compatible endpoint give you Claude, GPT, Gemini, DeepSeek, Qwen, Kimi, GLM, Grok and many other models, billed per token from a single balance. This extension makes OpenLux a named source in SillyTavern, so you pick it, paste your key and choose a model, without typing an endpoint.

This extension is made and maintained by OpenLux. OpenLux is a paid service: you top up a balance and each request is charged per token at the price of the model you pick.

![The OpenLux connection in SillyTavern](docs/connection.png)

## Requirements

- SillyTavern 1.20.0 or newer.
- An OpenLux account and API key. Sign up at [openlux.ai](https://www.openlux.ai/?channel=c_2dde2ybk&utm_source=sillytavern), then create a key on the [API keys page](https://www.openlux.ai/console/token). (The sign-up link carries a source tag that tells OpenLux you came from this extension. It changes nothing for you.)

## Install

1. In SillyTavern, open **Extensions** (the stacked blocks icon) and click **Install extension**.
2. Paste this repository's URL and click **Install just for me** (or **Install for all users**):

   ```
   https://github.com/openlux-dev/SillyTavern-OpenLux
   ```

3. Reload the page if SillyTavern asks you to.

## Connect

1. Open **API Connections** (the plug icon) and set **API** to **Chat Completion**.
2. Under **Chat Completion Source**, pick **OpenLux** in the **Custom Providers** group.
3. Paste your OpenLux API key (`sk-...`) into the **API Key** field, or pick a key you saved before. SillyTavern keeps it in its own secret storage; the extension never sees or stores it.
4. Click **Connect**. The **Model** dropdown fills with the chat models available to your key.
5. Choose a model and start chatting. **Test Message** sends a short request to check the connection.

## Settings

The OpenLux card under API Connections adds one setting:

| Setting | What it does |
| --- | --- |
| Model list | **Chat models only** (default) lists only models that answer chats through the OpenAI Chat Completions format. **All models** lists everything on OpenLux, including image, video, speech and embedding models, which cannot be used for chat. Click **Connect** again after changing it. |

## Good to know

- Every SillyTavern Chat Completion setting (temperature, top P, penalties, response length, streaming, and so on) is passed to the model as usual. A few models reject some parameters; if a model returns an error, try another model or reset that setting.
- The endpoint is `https://api.openlux.ai/v1`. Tick **Advanced: show endpoint and connection details** in the OpenLux card to see or change the connection details, and **Reset provider defaults** to restore them.
- Prices for each model are listed on the OpenLux [pricing page](https://www.openlux.ai/pricing). Long role-play chats send the whole conversation with every message, so token use grows with chat length.
- If you disable or remove the extension, a saved OpenLux connection keeps working as a plain Custom (OpenAI-compatible) connection; only the model list filter stops.

## What is sent where

- The extension itself sends nothing and stores no key. It only tells SillyTavern the OpenLux address and filters the model dropdown.
- When you click **Connect**, your SillyTavern server asks `https://api.openlux.ai/v1/models` for the model list.
- When you send a message or click **Test Message**, your SillyTavern server sends the prompt it built (character card, chat history, your message and the generation settings) to `https://api.openlux.ai/v1/chat/completions`. Nothing is sent before you pick OpenLux, enter a key and connect.

## Support

- Help with this extension: [open an issue](https://github.com/openlux-dev/SillyTavern-OpenLux/issues).
- Problems with SillyTavern itself belong in the [SillyTavern issue tracker](https://github.com/SillyTavern/SillyTavern/issues).

## License

AGPL-3.0. This extension is based on the [SillyTavern provider extension example](https://github.com/SillyTavern/Extension-ProviderExample), which is AGPL-3.0.
