import { createApp } from "vue";
import { createPinia } from "pinia";
import { createI18n } from "vue-i18n";
import PrimeVue from "primevue/config";
import { createChat } from "vue-parley";
import { createLiveKitCallHandlers, createFakeBackend, demoData } from "vue-parley/fakes";
import App from "./App.vue";
import { primeVueOptions } from "./theme";
import "vue-parley/style.css";
import "./style.css";

import { userId } from "./user";

// Connects to the local `docker compose up -d` LiveKit dev server (`ws://localhost:7880`,
// devkey / secret) by default. Override with `?lkUrl=wss://...&lkToken=...` if needed.
const backend = createFakeBackend(demoData(userId), { latency: 300 });
const call = createLiveKitCallHandlers({
  url: "ws://localhost:7880",
  apiKey: "devkey",
  apiSecret: "secret",
  identity: userId,
});

createApp(App)
  .use(createPinia())
  .use(createI18n({ legacy: false, locale: "fa", fallbackLocale: "en", messages: {} }))
  .use(PrimeVue, primeVueOptions)
  .use(
    createChat({
      chat: backend.chat,
      messages: backend.messages,
      media: backend.media,
      profile: backend.profile,
      call,
      screenShare: true,
      user: { id: userId, name: userId },
    }),
  )
  .mount("#app");
