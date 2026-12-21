// One SDK instance per page. Load it only after a checkout gesture and bind
// callbacks to the server-created transaction, never to a URL or price ID.
let loading, active;

function load() {
  const script = document.createElement("script");
  script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
  script.referrerPolicy = "no-referrer";
  return new Promise((resolve, reject) => {
    script.onload = () => resolve(window.Paddle);
    script.onerror = () => {
      loading = null;
      script.remove();
      reject(new Error("Checkout could not load."));
    };
    document.head.append(script);
  });
}

export async function checkoutClient({ environment, client_token: token }) {
  if (!loading) {
    loading = load().then(paddle => {
      if (environment === "sandbox") paddle.Environment.set("sandbox");
      paddle.Initialize({
        token,
        eventCallback({ name, data }) {
          if (!active || (data?.transaction_id && data.transaction_id !== active.id)) return;
          const { notify } = active;
          if (["checkout.completed", "checkout.closed", "checkout.error"].includes(name)) active = null;
          notify(name);
        },
      });
      return { paddle, token, environment };
    });
  }
  const client = await loading;
  if (client.token !== token || client.environment !== environment) throw new Error("Reload to continue.");
  return (id, notify) => {
    if (!/^txn_[a-z0-9]+$/.test(id)) throw new Error("Invalid transaction.");
    active = { id, notify };
    try {
      client.paddle.Checkout.open({ transactionId: id, settings: { displayMode: "overlay" } });
    } catch (error) {
      active = null;
      throw error;
    }
  };
}

export function portalUrl(url, environment) {
  const origin = environment === "sandbox" ? "https://sandbox-customer-portal.paddle.com" : "https://customer-portal.paddle.com";
  const target = new URL(url);
  if (target.origin !== origin || target.username || target.password || target.search || target.hash
      || !/^\/cpl_[a-z0-9]+\/?$/.test(target.pathname)) {
    throw new Error("Invalid portal address.");
  }
  return target.href;
}
