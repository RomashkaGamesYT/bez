const messages = {
  login_required: "Войди в почту",
  invalid_credentials: "Неверный email или пароль",
  email_not_confirmed: "Сначала подтверди email по ссылке из письма",
  user_already_exists: "Этот email уже зарегистрирован",
  weak_password: "Подбери более сложный пароль",
  over_email_send_rate_limit: "Подожди перед повторной отправкой письма",
  over_request_rate_limit: "Слишком много запросов. Попробуй позже",
  invalid_input: "Проверь поля письма или адрес ящика",
  handle_taken: "Этот адрес уже занят. Выбери другой",
  no_recipient: "Получатель недоступен",
  rate_limited: "Слишком часто. Подожди минуту",
  draft_limit: "Сохранилось 100 черновиков. Удали ненужные",
  unavailable: "Диалог или черновик недоступен",
  PGRST202: "База писем ещё не настроена",
  PGRST301: "Войди в почту",
  PGRST303: "Войди в почту",
};
function fail(error, payload = {}) {
  if (!error) return;
  if (error.message === "no_recipient" && payload.random)
    throw Error("Пока нет доступных получателей");
  throw Error(
    messages[error.code] ||
      messages[error.message] ||
      "Не удалось выполнить запрос. Проверь подключение и настройки Supabase",
  );
}
export function createAdapter(client) {
  async function rpc(op, payload) {
    const { data, error } = await client.rpc("bez_mail", { op, payload });
    fail(error, payload);
    return data;
  }
  return async (action, p = {}) => {
    if (action === "register" || action === "login") {
      const credentials = { email: p.email.trim(), password: p.password };
      const { data, error } =
        action === "login"
          ? await client.auth.signInWithPassword(credentials)
          : await client.auth.signUp({
              ...credentials,
              options: {
                data: { mail_handle: p.handle.toLowerCase() },
                emailRedirectTo: location.origin + location.pathname,
              },
            });
      fail(error);
      return { confirm: !data.session };
    }
    if (action === "logout") {
      const { error } = await client.auth.signOut({ scope: "local" });
      fail(error);
      return {};
    }
    const {
      data: { session },
      error,
    } = await client.auth.getSession();
    if (error || !session) throw Error(messages.login_required);
    const result = await rpc(action, p);
    if (action === "state") {
      if (result.needsHandle) {
        const handle = session.user.user_metadata?.mail_handle;
        if (typeof handle === "string" && /^[a-z0-9_]{3,24}$/.test(handle)) {
          try {
            await rpc("claim", { handle });
          } catch (e) {
            if (e.message === messages.handle_taken)
              return { needsHandle: true };
            throw e;
          }
          const state = await rpc("state", {});
          state.me.email = session.user.email;
          return state;
        }
        return result;
      }
      result.me.email = session.user.email;
    }
    return result;
  };
}
