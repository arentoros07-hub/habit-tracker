(() => {
  if (!window.ritmSupabase) {
    accountScriptError();
    return;
  }
  const { url, publishableKey } = window.ritmSupabase;
  const startup = $("#startup-status");
  const main = $("main");
  function setLoading(loading) {
    main.hidden = loading;
    $("nav").inert = loading;
    $("#settings").disabled = loading;
    startup.hidden = !loading;
  }

  if (!url || !publishableKey) {
    setLoading(false);
    return;
  }

  const button = $("#account");
  const status = $("#account-status");
  const initialData = () => ({
    habits: [
      ["Пить воду", "2 литра"],
      ["Тренировка", "30 минут"],
      ["Чтение", "20 страниц"],
      ["Прогулка", "8 000 шагов"],
      ["Ранний подъём", "До 7 утра"],
    ].map(([name, goal], index) => ({
      name,
      goal,
      i: index,
      id: index + 1,
      from: today(),
    })),
    notes: {},
    marks: {},
    moods: {},
  });
  let api;
  let activeUser;
  let pending;
  let saving;

  function message(text) {
    status.textContent = text;
    status.hidden = !text;
  }

  window.queueAccountSave = function (snapshot) {
    if (!activeUser) return false;
    accountEmpty = false;
    pending = JSON.stringify(snapshot);
    void flush();
    return true;
  };

  function flush() {
    if (saving) return saving;
    saving = (async () => {
      while (activeUser && pending !== undefined) {
        const userId = activeUser.id;
        const snapshot = pending;
        pending = undefined;
        message("Сохраняем в аккаунте…");
        try {
          const { error } = await api.from("ritm_accounts").upsert({
            user_id: userId,
            body: JSON.parse(snapshot),
          });
          if (error) throw error;
        } catch {
          if (activeUser?.id !== userId) return false;
          pending ??= snapshot;
          message("Не удалось синхронизировать. Нажмите «Повторить» в меню аккаунта.");
          return false;
        }
      }
      if (activeUser) message("");
      return true;
    })().finally(() => { saving = undefined; });
    return saving;
  }

  function showGuest() {
    activeUser = undefined;
    pending = undefined;
    data = structuredClone(guestData);
    message("");
    button.textContent = "Войти";
    modal.close();
    go();
  }

  async function readAccount(user) {
    const { data: row, error } = await api.from("ritm_accounts")
      .select("body").eq("user_id", user.id).maybeSingle();
    if (error) throw error;
    return row;
  }

  function showLoadedAccount(user, row) {
    activeUser = user;
    data = row?.body ?? initialData();
    data.moods ??= {};
    accountEmpty = !row;
    button.textContent = "Аккаунт";
    modal.close();
    message("");
    go();
  }

  async function readStartup() {
    const { createClient } = await import("https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.49.4/+esm");
    api ??= createClient(url, publishableKey);
    const { data: result, error } = await api.auth.getSession();
    if (error) throw error;
    const user = result.session?.user;
    return { user, row: user ? await readAccount(user) : null };
  }

  let accountEmpty = false;
  function showAccount() {
    popup("Аккаунт", `
      <p>${esc(activeUser.email || "")}</p>
      ${accountEmpty ? '<button id="copy-guest" class="wide">Скопировать данные с этого устройства</button>' : ''}
      <button id="retry-sync" class="wide">Повторить синхронизацию</button>
      <button id="logout" class="primary wide">Выйти</button>`);
    const copy = $("#copy-guest");
    if (copy) copy.onclick = () => {
      if (!confirm("Скопировать гостевые данные в этот аккаунт?")) return;
      data = structuredClone(guestData);
      save();
      accountEmpty = false;
      modal.close();
      go();
    };
    $("#retry-sync").onclick = async () => { if (await flush()) modal.close(); };
    $("#logout").onclick = async (event) => {
      event.target.disabled = true;
      $("main").inert = true;
      try {
        if (!(await flush())) return;
        const { error } = await api.auth.signOut({ scope: "local" });
        if (error) message("Не удалось выйти. Попробуйте ещё раз.");
        else showGuest();
      } finally {
        $("main").inert = false;
        event.target.disabled = false;
      }
    };
  }

  function showLogin() {
    popup("Вход в «Ритм»", `
      <form id="login-form">
        <label>Электронная почта<input type="email" name="email" autocomplete="email" required></label>
        <p>Пришлём ссылку для входа. При первом входе создадим аккаунт.</p>
        <button class="primary wide">Получить ссылку</button>
        <p role="status"></p>
      </form>`);
    $("#login-form").onsubmit = async (event) => {
      event.preventDefault();
      const form = event.target;
      const submit = form.querySelector("button");
      const feedback = form.querySelector('[role="status"]');
      submit.disabled = true;
      try {
        const { error } = await api.auth.signInWithOtp({
          email: form.elements.email.value.trim(),
          options: { emailRedirectTo: location.origin + location.pathname },
        });
        if (error) throw error;
        feedback.textContent = "Проверьте почту и откройте ссылку из письма.";
      } catch {
        feedback.textContent = "Не удалось отправить ссылку. Попробуйте ещё раз.";
      } finally {
        submit.disabled = false;
      }
    };
  }

  async function connect() {
    button.hidden = false;
    button.disabled = true;
    startup.textContent = "Загружаем данные…";
    setLoading(true);
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Account loading timed out")), 10000);
      });
      const { user, row } = await Promise.race([readStartup(), timeout]);
      if (user) showLoadedAccount(user, row);
      else showGuest();
      api.auth.onAuthStateChange((event, session) => {
        if (event === "SIGNED_OUT" && activeUser) showGuest();
        if (event === "SIGNED_IN" && session?.user.id !== activeUser?.id)
          location.reload();
      });
      button.onclick = () => activeUser ? showAccount() : showLogin();
      setLoading(false);
    } catch {
      startup.textContent = "Не удалось загрузить данные. Попробуйте подключиться ещё раз.";
      button.textContent = "Повторить вход";
      button.onclick = connect;
    } finally {
      clearTimeout(timer);
      button.disabled = false;
    }
  }

  addEventListener("beforeunload", (event) => {
    if (pending === undefined && !saving) return;
    event.preventDefault();
    event.returnValue = "";
  });
  void connect();
})();
