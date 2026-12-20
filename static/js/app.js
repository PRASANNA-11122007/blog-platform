/* DevBlog frontend: a small single-page app that talks to the Flask REST API. */

const appEl = document.getElementById("app");
const navLinks = document.getElementById("nav-links");
const menuBtn = document.getElementById("menu-btn");
const toastEl = document.getElementById("toast");

let currentUser = null;
const homeState = { q: "", page: 1 };

/* ---------------- helpers ---------------- */
function esc(value) {
  return String(value).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtDate(iso) {
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

let toastTimer;
function toast(message, type = "ok") {
  toastEl.textContent = message;
  toastEl.className = "toast show" + (type === "error" ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toastEl.className = "toast"; }, 3200);
}

async function api(path, method = "GET", body = null) {
  const options = {
    method,
    credentials: "same-origin",
    headers: { "X-Requested-With": "XMLHttpRequest" },
  };
  if (body) {
    options.headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }
  const res = await fetch("/api" + path, options);
  let data = {};
  try { data = await res.json(); } catch (e) { /* empty body */ }
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

function go(hash) { location.hash = hash; }

/* ---------------- navbar ---------------- */
function updateNav() {
  if (currentUser) {
    navLinks.innerHTML = `
      <a href="#/">Home</a>
      <a href="#/new">Write</a>
      <span class="nav-user">${esc(currentUser.username)}</span>
      <button class="link" id="logout-btn">Logout</button>`;
    document.getElementById("logout-btn").addEventListener("click", async () => {
      try { await api("/logout", "POST"); } catch (e) { /* ignore */ }
      currentUser = null;
      updateNav();
      toast("Logged out.");
      go("#/");
    });
  } else {
    navLinks.innerHTML = `
      <a href="#/">Home</a>
      <a href="#/login">Login</a>
      <a href="#/register" class="btn small">Sign up</a>`;
  }
}

menuBtn.addEventListener("click", () => {
  const open = navLinks.classList.toggle("open");
  menuBtn.setAttribute("aria-expanded", open);
});

/* ---------------- views ---------------- */
async function viewHome() {
  appEl.innerHTML = `
    <section class="hero">
      <h1>Share your ideas with the <span class="gradient-text">developer community</span></h1>
      <p>Read posts, write your own and join the conversation.</p>
    </section>
    <form class="search" id="search-form">
      <input type="search" id="search-input" placeholder="Search posts..." value="${esc(homeState.q)}" maxlength="100">
      <button class="btn" type="submit">Search</button>
    </form>
    <div id="list"><p class="muted center">Loading posts...</p></div>`;

  document.getElementById("search-form").addEventListener("submit", (e) => {
    e.preventDefault();
    homeState.q = document.getElementById("search-input").value.trim();
    homeState.page = 1;
    loadPosts();
  });
  await loadPosts();
}

async function loadPosts() {
  const list = document.getElementById("list");
  const params = new URLSearchParams({ page: homeState.page });
  if (homeState.q) params.set("q", homeState.q);
  const data = await api("/posts?" + params.toString());

  if (data.posts.length === 0) {
    list.innerHTML = `<div class="card center"><p class="muted">No posts found. ${currentUser ? '<a href="#/new">Write the first one!</a>' : "Sign up to write the first one!"}</p></div>`;
    return;
  }

  list.innerHTML = `
    <div class="post-list">
      ${data.posts.map((p) => `
        <article class="card post-card">
          <h2><a href="#/post/${p.id}">${esc(p.title)}</a></h2>
          <p>${esc(p.excerpt)}</p>
          <div class="meta">
            <span>By ${esc(p.author)}</span>
            <span>${fmtDate(p.created_at)}</span>
            <span>${p.comment_count} comment${p.comment_count === 1 ? "" : "s"}</span>
          </div>
        </article>`).join("")}
    </div>
    <div class="pagination">
      <button class="btn ghost small" id="prev" ${data.page <= 1 ? "disabled" : ""}>Previous</button>
      <span>Page ${data.page} of ${data.pages}</span>
      <button class="btn ghost small" id="next" ${data.page >= data.pages ? "disabled" : ""}>Next</button>
    </div>`;

  document.getElementById("prev").addEventListener("click", () => { homeState.page--; loadPosts(); window.scrollTo(0, 0); });
  document.getElementById("next").addEventListener("click", () => { homeState.page++; loadPosts(); window.scrollTo(0, 0); });
}

async function viewPost(id) {
  const { post } = await api("/posts/" + id);
  const isOwner = currentUser && currentUser.id === post.user_id;
  const edited = post.updated_at !== post.created_at;

  appEl.innerHTML = `
    <article class="card article">
      <h1>${esc(post.title)}</h1>
      <div class="meta">
        <span>By ${esc(post.author)}</span>
        <span>${fmtDate(post.created_at)}</span>
        ${edited ? `<span>Edited ${fmtDate(post.updated_at)}</span>` : ""}
      </div>
      <div class="body">${esc(post.content)}</div>
      ${isOwner ? `
        <div class="actions">
          <a class="btn ghost small" href="#/edit/${post.id}">Edit</a>
          <button class="btn danger small" id="delete-post">Delete</button>
        </div>` : ""}
    </article>

    <section class="comments">
      <h2 id="comments-title">Comments</h2>
      <div id="comments-list"></div>
      <div id="comment-box"></div>
    </section>`;

  if (isOwner) {
    document.getElementById("delete-post").addEventListener("click", async () => {
      if (!confirm("Delete this post and all its comments?")) return;
      try {
        await api("/posts/" + post.id, "DELETE");
        toast("Post deleted.");
        go("#/");
      } catch (err) { toast(err.message, "error"); }
    });
  }

  renderCommentBox(post);
  await loadComments(post);
}

function renderCommentBox(post) {
  const box = document.getElementById("comment-box");
  if (!currentUser) {
    box.innerHTML = `<div class="card center"><p class="muted"><a href="#/login">Log in</a> or <a href="#/register">sign up</a> to join the discussion.</p></div>`;
    return;
  }
  box.innerHTML = `
    <form class="comment-form" id="comment-form">
      <label>Add a comment
        <textarea id="comment-text" maxlength="1000" required placeholder="Share your thoughts..."></textarea>
      </label>
      <div><button class="btn" type="submit">Post comment</button></div>
    </form>`;

  document.getElementById("comment-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const field = document.getElementById("comment-text");
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      await api(`/posts/${post.id}/comments`, "POST", { content: field.value });
      field.value = "";
      toast("Comment added.");
      await loadComments(post);
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
    }
  });
}

async function loadComments(post) {
  const { comments } = await api(`/posts/${post.id}/comments`);
  document.getElementById("comments-title").textContent = `Comments (${comments.length})`;
  const list = document.getElementById("comments-list");

  if (comments.length === 0) {
    list.innerHTML = `<p class="muted">No comments yet. Be the first!</p>`;
    return;
  }

  list.innerHTML = comments.map((c) => {
    const canDelete = currentUser && (currentUser.id === c.user_id || currentUser.id === post.user_id);
    return `
      <div class="comment">
        <div class="comment-head">
          <span><strong>${esc(c.author)}</strong> &middot; ${fmtDate(c.created_at)}</span>
          ${canDelete ? `<button class="btn danger small" data-del="${c.id}">Delete</button>` : ""}
        </div>
        <p>${esc(c.content)}</p>
      </div>`;
  }).join("");

  list.querySelectorAll("[data-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this comment?")) return;
      try {
        await api("/comments/" + btn.dataset.del, "DELETE");
        toast("Comment deleted.");
        await loadComments(post);
      } catch (err) { toast(err.message, "error"); }
    });
  });
}

async function viewEditor(id = null) {
  if (!currentUser) {
    toast("Please log in first.", "error");
    return go("#/login");
  }

  let post = { title: "", content: "" };
  if (id) {
    post = (await api("/posts/" + id)).post;
    if (post.user_id !== currentUser.id) {
      toast("You can only edit your own posts.", "error");
      return go("#/");
    }
  }

  appEl.innerHTML = `
    <div class="card form-card wide">
      <h1>${id ? "Edit post" : "Write a new post"}</h1>
      <form id="post-form">
        <label>Title
          <input type="text" id="title" maxlength="150" required value="${esc(post.title)}">
        </label>
        <label>Content
          <textarea id="content" class="big" maxlength="20000" required>${esc(post.content)}</textarea>
        </label>
        <div class="actions">
          <button class="btn" type="submit">${id ? "Save changes" : "Publish"}</button>
          <a class="btn ghost" href="${id ? "#/post/" + id : "#/"}">Cancel</a>
        </div>
      </form>
    </div>`;

  document.getElementById("post-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button[type=submit]");
    const payload = {
      title: document.getElementById("title").value,
      content: document.getElementById("content").value,
    };
    btn.disabled = true;
    try {
      const result = id
        ? await api("/posts/" + id, "PUT", payload)
        : await api("/posts", "POST", payload);
      toast(id ? "Post updated." : "Post published.");
      go("#/post/" + result.id);
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  });
}

function viewLogin() {
  appEl.innerHTML = `
    <div class="card form-card">
      <h1>Welcome back</h1>
      <form id="login-form">
        <label>Email <input type="email" id="email" required autocomplete="email"></label>
        <label>Password <input type="password" id="password" required autocomplete="current-password"></label>
        <button class="btn" type="submit">Log in</button>
      </form>
      <p class="alt">No account yet? <a href="#/register">Sign up</a></p>
    </div>`;

  document.getElementById("login-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const data = await api("/login", "POST", {
        email: document.getElementById("email").value,
        password: document.getElementById("password").value,
      });
      currentUser = data.user;
      updateNav();
      toast("Logged in successfully.");
      go("#/");
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  });
}

function viewRegister() {
  appEl.innerHTML = `
    <div class="card form-card">
      <h1>Create your account</h1>
      <form id="register-form">
        <label>Username <input type="text" id="username" required minlength="3" maxlength="30" autocomplete="username"></label>
        <label>Email <input type="email" id="email" required autocomplete="email"></label>
        <label>Password (min 8 characters) <input type="password" id="password" required minlength="8" autocomplete="new-password"></label>
        <button class="btn" type="submit">Sign up</button>
      </form>
      <p class="alt">Already registered? <a href="#/login">Log in</a></p>
    </div>`;

  document.getElementById("register-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector("button");
    btn.disabled = true;
    try {
      const data = await api("/register", "POST", {
        username: document.getElementById("username").value,
        email: document.getElementById("email").value,
        password: document.getElementById("password").value,
      });
      currentUser = data.user;
      updateNav();
      toast("Account created. Welcome!");
      go("#/");
    } catch (err) {
      toast(err.message, "error");
      btn.disabled = false;
    }
  });
}

function viewNotFound() {
  appEl.innerHTML = `<div class="card center"><h1>404</h1><p class="muted">That page does not exist.</p><p class="alt"><a href="#/">Back to home</a></p></div>`;
}

/* ---------------- router ---------------- */
async function route() {
  const parts = (location.hash.slice(1) || "/").split("/").filter(Boolean);
  window.scrollTo(0, 0);
  navLinks.classList.remove("open");
  menuBtn.setAttribute("aria-expanded", "false");

  try {
    if (parts.length === 0) return await viewHome();
    if (parts[0] === "post" && parts[1]) return await viewPost(parts[1]);
    if (parts[0] === "new") return await viewEditor();
    if (parts[0] === "edit" && parts[1]) return await viewEditor(parts[1]);
    if (parts[0] === "login") return viewLogin();
    if (parts[0] === "register") return viewRegister();
    return viewNotFound();
  } catch (err) {
    appEl.innerHTML = `<div class="card error-box"><p>${esc(err.message)}</p><p class="alt"><a href="#/">Back to home</a></p></div>`;
  }
}

window.addEventListener("hashchange", route);

(async function init() {
  document.getElementById("year").textContent = new Date().getFullYear();
  try {
    currentUser = (await api("/me")).user;
  } catch (err) {
    toast(err.message, "error");
  }
  updateNav();
  route();
})();
