import { createClient } from "@supabase/supabase-js";
import { createAdapter } from "./adapter.js";

if (location.protocol !== "file:" && location.search !== "?demo") {
  const client = createClient(BEZ_URL, BEZ_KEY);
  window.bezCloud = createAdapter(client);
  let activeId;
  client.auth.onAuthStateChange((event, session) => {
    const nextId = session?.user.id;
    if (activeId && nextId !== activeId) location.replace(location.pathname);
    activeId = nextId;
  });
}
