// The default theme plus a few lines of CSS (light/dark screenshots), the promo video under the home hero, and a visible language button in the navbar.
import { h } from "vue";
import DefaultTheme from "vitepress/theme";
import HeroVideo from "./HeroVideo.vue";
import LangSwitch from "./LangSwitch.vue";
import HeroInstall from "./HeroInstall.vue";
import "./custom.css";

export default {
  extends: DefaultTheme,
  Layout: () => h(DefaultTheme.Layout, null, { "home-hero-actions-after": () => h(HeroInstall), "home-hero-after": () => h(HeroVideo), "nav-bar-content-after": () => h(LangSwitch) }),
};
