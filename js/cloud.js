import { supabaseConfig } from "./supabase-config.js";
import { mergeWorkspaces } from "./merge.js";
import { createPrivacyEnvelope, decryptPrivacyEnvelope, isPrivacyEnvelope, loadPrivacyKey } from "./privacy.js";

const ACTIVE_KEY = "avaluatro.cloud.active.v1";
const LOCAL_MODE_KEY = "avaluatro.cloud.local-mode.v1";
const CACHE_PREFIX = "avaluatro.cloud.workspace.v1:";

function cacheKey(url, userId) {
  return CACHE_PREFIX + encodeURIComponent(url) + ":" + encodeURIComponent(userId);
}

function isEmptyWorkspace(payload) {
  if (!payload || typeof payload !== "object") return false;
  const collections = [
    "students",
    "classGroups",
    "subjects",
    "activities",
    "assessments",
    "dailyAssessments",
    "teachingOffers",
    "additionalGroups"
  ];
  return collections.every(key => Array.isArray(payload[key]) && payload[key].length === 0);
}

function publicConfig(url, key) {
  const parsed = new URL(url);
  if ((parsed.protocol !== "https:" && !(parsed.protocol === "http:" && ["localhost", "127.0.0.1"].includes(parsed.hostname))) ||
      parsed.username || parsed.password || parsed.search || parsed.hash || parsed.pathname !== "/") {
    throw new Error("Introdueix l'URL HTTPS base del projecte Supabase.");
  }
  if (!key || key.startsWith("sb_secret_")) throw new Error("Cal una clau publicable o anon, mai una clau secreta.");
  if (key.split(".").length === 3) {
    try {
      const payload = JSON.parse(atob(key.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
      if (payload.role === "service_role") throw new Error("No facis servir una clau service_role.");
    } catch (error) {
      if (error.message === "No facis servir una clau service_role.") throw error;
      throw new Error("La clau JWT no és vàlida.");
    }
  }
  return { url: parsed.origin, key };
}

export function createCloud({ readLocal, applyData, validate, serialize, notify, projectConfig = supabaseConfig }) {
  const dialog = document.querySelector("#cloud-dialog");
  const button = document.querySelector("#cloud-button");
  const status = document.querySelector("#cloud-status");
  const detail = document.querySelector("#cloud-detail");
  const form = document.querySelector("#cloud-config-form");
  const emailInput = document.querySelector("#cloud-email");
  const passwordInput = document.querySelector("#cloud-password");
  const termsInput = document.querySelector("#cloud-terms");
  const privacyInput = document.querySelector("#cloud-privacy");
  const consents = document.querySelector("#cloud-consents");
  const signupButton = document.querySelector("#cloud-signup");
  const recoveryForm = document.querySelector("#cloud-recovery-form");
  const newPasswordInput = document.querySelector("#cloud-new-password");
  const retryButton = document.querySelector("#cloud-retry");
  const remoteButton = document.querySelector("#cloud-use-remote");
  const localButton = document.querySelector("#cloud-use-local");
  const disconnectButton = document.querySelector("#cloud-disconnect");
  const privacy = document.querySelector("#privacy-status");
  let config, client, active, cache, rawCache;
  let busy = false;
  let stale = false;
  let connection = "local";
  let lastError = "";
  let info = "";
  let onboarding = false;
  let authRequired = false;
  let projectMismatch = false;
  let recovering = new URLSearchParams(location.hash.slice(1)).get("type") === "recovery";
  let authenticating = false;
  let sessionPassword = null;
  let privacyNeedsRewrap = false;

  function display() {
    let text = "Mode local";
    let description = "El mode local funciona sense compte. Introdueix el correu i la contrasenya per entrar o crear un compte.";
    let indicator = "local";
    if (active) {
      indicator = connection === "connected" && !cache.pending && !cache.conflict && !stale ? "connected" : "warning";
      if (projectMismatch) text = "Còpia d'un altre projecte";
      else if (stale) text = "Una altra pestanya ha fet canvis";
      else if (cache.conflict) text = "Conflicte de sincronització";
      else if (connection === "offline") text = cache.pending ? "Sense connexió · canvis pendents" : "Sense connexió al servidor";
      else if (connection === "syncing") text = "Sincronitzant…";
      else if (cache.pending) text = "Canvis pendents";
      else if (connection === "connected") text = "Núvol sincronitzat";
      else text = "Comprovant el núvol…";
      description = `${text}. ${cache.pending ? "Els canvis són al dispositiu i encara no estan sincronitzats. " : ""}${info || lastError}`;
    } else if (lastError) {
      description = lastError;
      indicator = "warning";
      text = "Error del núvol";
    } else if (info) {
      description = info;
    }
    if (recovering) description = info || lastError || "Introdueix una contrasenya nova per al teu compte.";
    status.textContent = text;
    button.dataset.status = indicator;
    button.title = description;
    detail.textContent = description;
    form.hidden = recovering || !client || projectMismatch || (Boolean(active) && !authRequired);
    recoveryForm.hidden = !recovering;
    signupButton.hidden = Boolean(active);
    if (consents) consents.hidden = Boolean(active);
    retryButton.hidden = !active || stale || projectMismatch || recovering;
    remoteButton.hidden = !active || !cache.conflict || stale || projectMismatch || recovering;
    localButton.hidden = !active || !cache.conflict || stale || projectMismatch || recovering;
    disconnectButton.hidden = !active || recovering;
    privacy.textContent = projectMismatch
      ? "Aquesta còpia es desa només al dispositiu i no se sincronitzarà amb el projecte actual."
      : active
        ? "Les dades es desen al dispositiu i se sincronitzen amb el núvol quan hi ha connexió."
        : "Les dades es desen al dispositiu.";
  }

  function setCache(next) {
    const key = cacheKey(active.url, active.userId);
    if (localStorage.getItem(key) !== rawCache) {
      stale = true;
      display();
      throw new Error("Una altra pestanya ha modificat aquesta còpia. Recarrega abans de continuar.");
    }
    const nextRaw = JSON.stringify(next);
    localStorage.setItem(key, nextRaw);
    rawCache = nextRaw;
    cache = next;
  }

  function initializeClient() {
    if (!config) return;
    client = globalThis.supabase.createClient(config.url, config.key);
    client.auth.onAuthStateChange((event, session) => {
      if (event === "INITIAL_SESSION" && !session && recovering) {
        recovering = false;
        setTimeout(() => {
          reportError(new Error("L'enllaç de recuperació ha caducat o no és vàlid. Demana'n un altre."));
          if (!dialog.open) dialog.showModal();
        }, 0);
        return;
      }
      if (event === "PASSWORD_RECOVERY" && session?.user) {
        recovering = true;
        info = "";
        lastError = "";
        setTimeout(() => {
          display();
          if (!dialog.open) dialog.showModal();
        }, 0);
        return;
      }
      if (event === "SIGNED_IN" && session?.user) {
        setTimeout(() => {
          if (recovering) return;
          if (!active) {
            if (!localStorage.getItem(LOCAL_MODE_KEY)) activate(session.user).catch(reportError);
          } else if (projectMismatch) {
            return;
          } else if (session.user.id === active.userId) {
            authRequired = false;
            sync();
          } else {
            authRequired = true;
            reportError(new Error("Aquest espai pertany a un altre compte. Inicia sessió amb el compte original."));
          }
        }, 0);
      }
    });
  }

  function reportError(error) {
    const previousError = lastError;
    lastError = error.message || String(error);
    info = "";
    if (active) connection = "offline";
    display();
    if (previousError !== lastError) {
      notify(`No s'ha pogut sincronitzar amb Supabase: ${lastError}${active && cache.pending ? " Els canvis continuen desats al dispositiu, pendents de sincronitzar." : ""}`, true);
    }
  }

  async function sessionForActive(target = active) {
    if (!client || !target) throw new Error("Falta la configuració del projecte.");
    const { data: result, error } = await client.auth.getSession();
    if (error) {
      authRequired = true;
      throw error;
    }
    if (!result.session || result.session.user.id !== target.userId) {
      authRequired = true;
      throw new Error("La sessió ha caducat o pertany a un altre compte. Torna a iniciar sessió.");
    }
    authRequired = false;
    return result.session;
  }

  async function fetchRemote(target = active) {
    await sessionForActive(target);
    const { data: row, error } = await client.from("avaluatro_workspaces")
      .select("revision,payload").eq("user_id", target.userId).maybeSingle();
    if (error) throw error;
    if (!row) return null;
    if (isPrivacyEnvelope(row.payload)) {
      const payload = await decryptPrivacyEnvelope(row.payload, sessionPassword, target.url, target.userId);
      return { ...row, payload: validate(payload), encryptedPayload: row.payload, legacy: false };
    }
    return { ...row, payload: validate(row.payload), encryptedPayload: null, legacy: true };
  }

  async function activate(user) {
    if (active || onboarding || !config) return;
    onboarding = true;
    let activated = false;
    try {
      const key = cacheKey(config.url, user.id);
      const stored = localStorage.getItem(key);
      if (stored) {
        const saved = JSON.parse(stored);
        const validated = validate(saved.payload);
        active = { url: config.url, userId: user.id };
        cache = saved;
        rawCache = stored;
        localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
        applyData(validated);
      } else {
        const target = { url: config.url, userId: user.id };
        const remote = await fetchRemote(target);
        const localPayload = serialize(readLocal());
        const localIsEmpty = isEmptyWorkspace(localPayload);
        let useLocal;
        if (!remote && localIsEmpty) {
          localStorage.setItem(LOCAL_MODE_KEY, "1");
          display();
          return;
        }
        if (remote && localIsEmpty) {
          useLocal = false;
        } else {
          useLocal = globalThis.confirm(remote
            ? "Aquest compte ja té dades al núvol. Vols substituir-les per la còpia local d'aquest dispositiu?\n\nCancel·la per escollir la còpia del núvol. Exporta primer una còpia si cal."
            : "Aquest compte encara no té dades al núvol. Vols pujar-hi la còpia local d'aquest dispositiu?\n\nCancel·la per romandre en mode local.");
        }
        if (!remote && !useLocal) {
          localStorage.setItem(LOCAL_MODE_KEY, "1");
          display();
          return;
        }
        if (remote && !useLocal && !localIsEmpty && !globalThis.confirm("Vols obrir la còpia del núvol? La còpia local es conservarà separada en aquest dispositiu.")) {
          localStorage.setItem(LOCAL_MODE_KEY, "1");
          display();
          return;
        }
        const payload = useLocal ? serialize(readLocal()) : remote.payload;
        const validated = validate(payload);
        active = target;
        cache = { payload, base: useLocal ? remote?.payload ?? null : payload, revision: remote?.revision ?? null, pending: useLocal, conflict: false, encryptedPayload: useLocal ? null : remote?.encryptedPayload || null };
        rawCache = null;
        setCache(cache);
        localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
        applyData(validated);
      }
      stale = false;
      lastError = "";
      info = "";
      connection = "checking";
      activated = true;
      display();
      dialog.close();
      await sync();
    } catch (error) {
      if (!activated) {
        active = undefined;
        cache = undefined;
        rawCache = undefined;
      }
      throw error;
    } finally {
      onboarding = false;
    }
  }

  async function encryptForCloud(payload) {
    if (!active) throw new Error("No hi ha cap compte actiu.");
    const existingKey = await loadPrivacyKey(active.url, active.userId);
    if (!existingKey && !sessionPassword) {
      throw new Error("Cal iniciar sessió amb la contrasenya per protegir i sincronitzar les dades.");
    }
    const envelope = await createPrivacyEnvelope(
      payload,
      sessionPassword,
      active.url,
      active.userId,
      privacyNeedsRewrap ? null : cache?.encryptedPayload || null,
      existingKey
    );
    privacyNeedsRewrap = false;
    cache.encryptedPayload = envelope;
    return envelope;
  }

  function reconcile(remote) {
    if (!remote) return false;
    const result = mergeWorkspaces(cache.base, cache.payload, remote.payload);
    if (result.conflict) return false;
    const validated = validate(result.merged);
    const changed = JSON.stringify(result.merged) !== JSON.stringify(cache.payload);
    setCache({ payload: result.merged, base: remote.payload, revision: remote.revision, pending: JSON.stringify(result.merged) !== JSON.stringify(remote.payload), conflict: false, encryptedPayload: remote.encryptedPayload || cache.encryptedPayload || null });
    if (changed) applyData(validated);
    return true;
  }

  async function sync() {
    if (!active || busy || stale || cache.conflict || projectMismatch || recovering) return;
    busy = true;
    connection = "syncing";
    display();
    try {
      const remote = await fetchRemote();
      if (stale || !active) return;
      if (remote && isEmptyWorkspace(cache.payload) && !isEmptyWorkspace(remote.payload)) {
        const validated = validate(remote.payload);
        setCache({
          payload: remote.payload,
          base: remote.payload,
          revision: remote.revision,
          pending: false,
          conflict: false,
          encryptedPayload: remote.encryptedPayload || null
        });
        applyData(validated);
        connection = "connected";
        lastError = "";
        info = "S'ha carregat la còpia del núvol perquè la còpia local estava buida.";
        return;
      }
      if (isEmptyWorkspace(cache.payload)) {
        setCache({
          ...cache,
          base: remote?.payload ?? cache.base,
          revision: remote?.revision ?? cache.revision,
          pending: false,
          conflict: false
        });
        connection = "connected";
        lastError = "";
        info = "No s'ha pujat una còpia buida.";
        return;
      }
      if ((remote?.revision ?? null) !== cache.revision && !reconcile(remote)) {
        setCache({ ...cache, conflict: true });
        connection = "connected";
        lastError = "La còpia del núvol ha canviat. Tria quina còpia vols conservar; exporta abans la còpia actual si cal.";
        notify(lastError, "warning");
        return;
      }
      while (cache.pending && !stale && active) {
        const payload = cache.payload;
        const encryptedPayload = await encryptForCloud(payload);
        const { data: rows, error } = await client.rpc("avaluatro_save_workspace", {
          expected_revision: cache.revision,
          new_payload: encryptedPayload
        });
        if (error) throw error;
        if (stale || !active) return;
        if (!rows?.length) {
          const latest = await fetchRemote();
          if (stale || !active) return;
          if (reconcile(latest)) continue;
          setCache({ ...cache, conflict: true });
          lastError = "La còpia del núvol ha canviat durant la sincronització. Tria quina còpia vols conservar.";
          notify(lastError, "warning");
          break;
        }
        setCache({ ...cache, base: payload, revision: rows[0].revision, pending: cache.payload !== payload, encryptedPayload });
      }
      connection = "connected";
      if (!cache.conflict) lastError = "";
    } catch (error) {
      reportError(error);
    } finally {
      busy = false;
      display();
    }
  }

  async function resolveConflict(useLocal) {
    if (!active || busy || stale || projectMismatch || recovering) return;
    const message = useLocal
      ? "Vols substituir la còpia del núvol per aquesta còpia del dispositiu? Els canvis remots es perdran. Exporta les dades que vulguis conservar."
      : "Vols substituir aquesta còpia del dispositiu per la del núvol? Els canvis locals pendents es perdran. Exporta'ls abans si els vols conservar.";
    if (!globalThis.confirm(message)) return;
    busy = true;
    try {
      const remote = await fetchRemote();
      if (stale || !active) return;
      if (!useLocal && !remote) throw new Error("No existeix cap còpia al núvol per carregar.");
      const payload = useLocal ? cache.payload : remote.payload;
      const validated = validate(payload);
      setCache({ payload, base: useLocal ? remote?.payload ?? null : payload, revision: remote?.revision ?? null, pending: useLocal, conflict: false, encryptedPayload: useLocal ? cache.encryptedPayload || null : remote?.encryptedPayload || null });
      if (!useLocal) applyData(validated);
      connection = "connected";
      lastError = "";
    } catch (error) {
      reportError(error);
    } finally {
      busy = false;
      display();
    }
    await sync();
  }

  button.addEventListener("click", () => dialog.showModal());
  document.querySelector("#cloud-close").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (authenticating) return;
    let previousLocalMode;
    let changedLocalMode = false;
    authenticating = true;
    form.querySelectorAll("button").forEach(button => { button.disabled = true; });
    try {
      if (!client || projectMismatch) throw new Error("La sincronització no està disponible. Contacta amb l'administrador.");
      const action = event.submitter?.value || "signin";
      const email = emailInput.value.trim();
      if (!email || !emailInput.checkValidity()) throw new Error("Introdueix un correu electrònic vàlid.");
      const redirectTo = location.origin + location.pathname;
      if (action === "reset") {
        const { error } = await client.auth.resetPasswordForEmail(email, { redirectTo });
        if (error) throw error;
        lastError = "";
        info = "Si el compte existeix, rebràs un correu per restablir la contrasenya.";
        display();
        notify(info);
        return;
      }
      if (action === "signup" && (termsInput || privacyInput)) {
        if (!termsInput?.checked || !privacyInput?.checked) {
          throw new Error("Cal acceptar els Termes d’ús i la Política de privacitat abans de crear el compte.");
        }
      }
      if (!passwordInput.value) throw new Error("Introdueix la contrasenya.");
      previousLocalMode = localStorage.getItem(LOCAL_MODE_KEY);
      localStorage.removeItem(LOCAL_MODE_KEY);
      changedLocalMode = true;
      const credentials = { email, password: passwordInput.value };
      sessionPassword = credentials.password;
      const signupOptions = action === "signup" && termsInput && privacyInput
        ? {
            emailRedirectTo: redirectTo,
            data: {
              terms_accepted: termsInput.checked,
              privacy_accepted: privacyInput.checked,
              legal_acceptance_at: new Date().toISOString(),
              legal_documents_version: "2026-11-18"
            }
          }
        : { emailRedirectTo: redirectTo };
      const { data: result, error } = action === "signup"
        ? await client.auth.signUp({ ...credentials, options: signupOptions })
        : await client.auth.signInWithPassword(credentials);
      if (error) throw error;
      passwordInput.value = "";
      lastError = "";
      info = action === "signup" && !result.session
        ? "Si el compte es pot crear, rebràs un correu de confirmació. Confirma'l i després inicia sessió."
        : "";
      display();
      if (info) notify(info);
    } catch (error) {
      if (changedLocalMode && previousLocalMode !== null) localStorage.setItem(LOCAL_MODE_KEY, previousLocalMode);
      reportError(error);
    } finally {
      authenticating = false;
      form.querySelectorAll("button").forEach(button => { button.disabled = false; });
    }
  });
  recoveryForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (authenticating) return;
    authenticating = true;
    const submit = recoveryForm.querySelector("button");
    submit.disabled = true;
    try {
      const { data: result, error } = await client.auth.updateUser({ password: newPasswordInput.value });
      if (error) throw error;
      sessionPassword = newPasswordInput.value;
      privacyNeedsRewrap = true;
      newPasswordInput.value = "";
      recovering = false;
      localStorage.removeItem(LOCAL_MODE_KEY);
      info = "";
      lastError = "";
      notify("Contrasenya actualitzada.");
      if (!active && result.user) await activate(result.user);
      else if (active && result.user?.id === active.userId) {
        authRequired = false;
        await sync();
      } else if (active) {
        authRequired = true;
        throw new Error("Aquest espai pertany a un altre compte. Inicia sessió amb el compte original.");
      }
      display();
    } catch (error) {
      reportError(error);
    } finally {
      authenticating = false;
      submit.disabled = false;
    }
  });
  retryButton.addEventListener("click", () => sync());
  remoteButton.addEventListener("click", () => resolveConflict(false));
  localButton.addEventListener("click", () => resolveConflict(true));
  disconnectButton.addEventListener("click", async () => {
    if (busy) {
      notify("Espera que acabi la sincronització abans de canviar de mode.", "warning");
      return;
    }
    if (!globalThis.confirm(projectMismatch
      ? "Aquesta còpia pertany a un projecte anterior i no se sincronitzarà amb el compte actual. Exporta-la abans de tornar al mode local. Vols continuar?"
      : cache.pending
      ? "Hi ha canvis sense sincronitzar. Es conservaran en aquest navegador per a aquest compte, però no arribaran al núvol fins que tornis a connectar-lo. Vols tornar al mode local?"
      : "Vols tornar al mode local? La còpia local original es conserva separada.")) return;
    try {
      const localData = readLocal();
      localStorage.setItem(LOCAL_MODE_KEY, "1");
      localStorage.removeItem(ACTIVE_KEY);
      active = undefined;
      cache = undefined;
      rawCache = undefined;
      stale = false;
      projectMismatch = false;
      connection = "local";
      lastError = "";
      info = "";
      authRequired = false;
      applyData(localData);
      display();
      dialog.close();
      if (client) {
        const { error } = await client.auth.signOut({ scope: "local" });
        if (error) {
          lastError = `No s'ha pogut tancar la sessió del núvol: ${error.message}. El mode local continua disponible.`;
          display();
          notify(lastError, true);
        }
      }
    } catch (error) {
      reportError(error);
    }
  });
  window.addEventListener("storage", event => {
    if (active && event.key === cacheKey(active.url, active.userId) && event.newValue !== rawCache) {
      stale = true;
      display();
      notify("Una altra pestanya ha modificat la còpia del núvol. Recarrega aquesta pestanya abans de continuar.", "warning");
    }
  });
  window.addEventListener("online", () => sync());
  window.addEventListener("offline", () => {
    if (active) {
      connection = "offline";
      display();
      notify("Sense connexió: els canvis es desen al dispositiu però no se sincronitzaran fins que torni la connexió.", "warning");
    }
  });
  setInterval(() => sync(), 30000);

  return {
    start() {
      try {
        config = publicConfig(projectConfig.url, projectConfig.key);
        const savedActive = localStorage.getItem(ACTIVE_KEY);
        if (savedActive) {
          const parsed = JSON.parse(savedActive);
          if (!parsed.url || !parsed.userId) throw new Error("La configuració del compte no és vàlida.");
          const stored = localStorage.getItem(cacheKey(parsed.url, parsed.userId));
          if (!stored) throw new Error("No s'ha trobat la còpia local del compte.");
          const saved = JSON.parse(stored);
          const validated = validate(saved.payload);
          active = parsed;
          cache = saved;
          rawCache = stored;
          applyData(validated);
          if (parsed.url !== config.url) {
            projectMismatch = true;
            connection = "offline";
            lastError = "Aquesta còpia pertany a un projecte anterior i no se sincronitzarà. Exporta-la abans de tornar al mode local i connectar el compte actual.";
            notify(lastError, "warning");
          }
        }
        initializeClient();
        display();
        if (active && !recovering) sync();
        else if (client && !recovering) client.auth.getSession().then(({ data: result, error }) => {
          if (error) throw error;
          if (result.session?.user && !localStorage.getItem(LOCAL_MODE_KEY)) return activate(result.session.user);
        }).catch(reportError);
      } catch (error) {
        reportError(error);
      }
    },
    isActive() { return Boolean(active); },
    getAccountId() { return active?.userId || null; },
    save(payload) {
      if (!active) return false;
      if (stale) throw new Error("Una altra pestanya ha modificat aquesta còpia. Recarrega abans de desar.");
      setCache({ ...cache, payload, pending: true });
      display();
      sync();
      return true;
    }
  };
}
