/** Globais mínimos de navegador para testes em Node. Importe antes dos módulos do app. */
const storage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.document ||= { title: "", addEventListener() {}, visibilityState: "visible" };
globalThis.localStorage ||= storage;
globalThis.window ||= {
  location: new URL("http://localhost/"),
  localStorage: storage,
  history: { replaceState() {} },
  document: globalThis.document,
  addEventListener() {},
  removeEventListener() {},
};
