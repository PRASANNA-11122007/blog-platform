"""DevBlog - Blog Platform with Comments (Flask + MySQL).

Run:  python app.py   then open http://127.0.0.1:5000
"""
import math
import os
import re
from functools import wraps

from dotenv import load_dotenv
from flask import Flask, jsonify, render_template, request, session
from pymysql.err import IntegrityError, MySQLError
from werkzeug.security import check_password_hash, generate_password_hash

load_dotenv()
import db  # noqa: E402  (imported after load_dotenv on purpose)

app = Flask(__name__)
app.config.update(
    SECRET_KEY=os.getenv("SECRET_KEY", "change-this-in-your-env-file"),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.getenv("COOKIE_SECURE", "0") == "1",  # set to 1 on Render (HTTPS)
)

PER_PAGE = 6
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
USERNAME_RE = re.compile(r"^[A-Za-z0-9_]{3,30}$")


# ----------------------------------------------------------------- helpers
def error(message, status=400):
    return jsonify({"error": message}), status


def clean(row):
    """Make a DB row JSON friendly (dates -> ISO strings)."""
    if row is None:
        return None
    out = dict(row)
    for key, value in out.items():
        if hasattr(value, "isoformat"):
            out[key] = value.isoformat()
    return out


def login_required(view):
    @wraps(view)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return error("Please log in first.", 401)
        return view(*args, **kwargs)

    return wrapper


def validate_post(data):
    title = str(data.get("title", "")).strip()
    content = str(data.get("content", "")).strip()
    if not 3 <= len(title) <= 150:
        return None, None, "Title must be 3 to 150 characters."
    if not 10 <= len(content) <= 20000:
        return None, None, "Content must be 10 to 20000 characters."
    return title, content, None


@app.before_request
def block_cross_site_writes():
    """Simple CSRF protection: write requests must carry a custom header,
    which other websites cannot add to requests made to our server."""
    if request.path.startswith("/api/") and request.method in ("POST", "PUT", "DELETE"):
        if request.headers.get("X-Requested-With") != "XMLHttpRequest":
            return error("Invalid request.", 400)


# ------------------------------------------------------------------- pages
@app.get("/")
def index():
    return render_template("index.html")


# -------------------------------------------------------------------- auth
@app.post("/api/register")
def register():
    data = request.get_json(silent=True) or {}
    username = str(data.get("username", "")).strip()
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not USERNAME_RE.match(username):
        return error("Username must be 3-30 characters (letters, numbers, underscore).")
    if not EMAIL_RE.match(email) or len(email) > 120:
        return error("Please enter a valid email address.")
    if not 8 <= len(password) <= 128:
        return error("Password must be at least 8 characters.")

    exists = db.query(
        "SELECT id FROM users WHERE username = %s OR email = %s",
        (username, email),
        one=True,
    )
    if exists:
        return error("Username or email is already registered.", 409)

    try:
        user_id = db.execute(
            "INSERT INTO users (username, email, password_hash) VALUES (%s, %s, %s)",
            (username, email, generate_password_hash(password)),
        )
    except IntegrityError:
        return error("Username or email is already registered.", 409)

    session.clear()
    session["user_id"] = user_id
    session["username"] = username
    return jsonify({"user": {"id": user_id, "username": username}}), 201


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    user = db.query(
        "SELECT id, username, password_hash FROM users WHERE email = %s",
        (email,),
        one=True,
    )
    if not user or not check_password_hash(user["password_hash"], password):
        return error("Invalid email or password.", 401)

    session.clear()
    session["user_id"] = user["id"]
    session["username"] = user["username"]
    return jsonify({"user": {"id": user["id"], "username": user["username"]}})


@app.post("/api/logout")
def logout():
    session.clear()
    return jsonify({"message": "Logged out."})


@app.get("/api/me")
def me():
    if "user_id" in session:
        return jsonify({"user": {"id": session["user_id"], "username": session["username"]}})
    return jsonify({"user": None})


# ------------------------------------------------------------------- posts
@app.get("/api/posts")
def list_posts():
    page = max(request.args.get("page", 1, type=int), 1)
    q = request.args.get("q", "").strip()[:100]

    where, params = "", []
    if q:
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        like = "%" + escaped + "%"
        where = "WHERE p.title LIKE %s OR p.content LIKE %s"
        params = [like, like]

    total = db.query(f"SELECT COUNT(*) AS n FROM posts p {where}", params, one=True)["n"]
    rows = db.query(
        f"""SELECT p.id, p.title, p.content, p.created_at, u.username AS author,
                   (SELECT COUNT(*) FROM comments c WHERE c.post_id = p.id) AS comment_count
            FROM posts p JOIN users u ON u.id = p.user_id
            {where}
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT %s OFFSET %s""",
        params + [PER_PAGE, (page - 1) * PER_PAGE],
    )

    posts = []
    for row in rows:
        row = clean(row)
        content = row.pop("content")
        row["excerpt"] = content[:180] + ("..." if len(content) > 180 else "")
        posts.append(row)

    return jsonify(
        {"posts": posts, "page": page, "pages": max(math.ceil(total / PER_PAGE), 1), "total": total}
    )


@app.get("/api/posts/<int:post_id>")
def get_post(post_id):
    post = db.query(
        """SELECT p.id, p.user_id, p.title, p.content, p.created_at, p.updated_at,
                  u.username AS author
           FROM posts p JOIN users u ON u.id = p.user_id
           WHERE p.id = %s""",
        (post_id,),
        one=True,
    )
    if not post:
        return error("Post not found.", 404)
    return jsonify({"post": clean(post)})


@app.post("/api/posts")
@login_required
def create_post():
    title, content, problem = validate_post(request.get_json(silent=True) or {})
    if problem:
        return error(problem)
    post_id = db.execute(
        "INSERT INTO posts (user_id, title, content) VALUES (%s, %s, %s)",
        (session["user_id"], title, content),
    )
    return jsonify({"id": post_id}), 201


@app.put("/api/posts/<int:post_id>")
@login_required
def update_post(post_id):
    post = db.query("SELECT user_id FROM posts WHERE id = %s", (post_id,), one=True)
    if not post:
        return error("Post not found.", 404)
    if post["user_id"] != session["user_id"]:
        return error("You can only edit your own posts.", 403)

    title, content, problem = validate_post(request.get_json(silent=True) or {})
    if problem:
        return error(problem)
    db.execute("UPDATE posts SET title = %s, content = %s WHERE id = %s", (title, content, post_id))
    return jsonify({"id": post_id})


@app.delete("/api/posts/<int:post_id>")
@login_required
def delete_post(post_id):
    post = db.query("SELECT user_id FROM posts WHERE id = %s", (post_id,), one=True)
    if not post:
        return error("Post not found.", 404)
    if post["user_id"] != session["user_id"]:
        return error("You can only delete your own posts.", 403)
    db.execute("DELETE FROM posts WHERE id = %s", (post_id,))
    return jsonify({"message": "Post deleted."})


# ---------------------------------------------------------------- comments
@app.get("/api/posts/<int:post_id>/comments")
def list_comments(post_id):
    rows = db.query(
        """SELECT c.id, c.user_id, c.content, c.created_at, u.username AS author
           FROM comments c JOIN users u ON u.id = c.user_id
           WHERE c.post_id = %s
           ORDER BY c.created_at ASC, c.id ASC""",
        (post_id,),
    )
    return jsonify({"comments": [clean(r) for r in rows]})


@app.post("/api/posts/<int:post_id>/comments")
@login_required
def add_comment(post_id):
    if not db.query("SELECT id FROM posts WHERE id = %s", (post_id,), one=True):
        return error("Post not found.", 404)

    content = str((request.get_json(silent=True) or {}).get("content", "")).strip()
    if not 1 <= len(content) <= 1000:
        return error("Comment must be 1 to 1000 characters.")

    comment_id = db.execute(
        "INSERT INTO comments (post_id, user_id, content) VALUES (%s, %s, %s)",
        (post_id, session["user_id"], content),
    )
    return jsonify({"id": comment_id}), 201


@app.delete("/api/comments/<int:comment_id>")
@login_required
def delete_comment(comment_id):
    row = db.query(
        """SELECT c.user_id AS comment_owner, p.user_id AS post_owner
           FROM comments c JOIN posts p ON p.id = c.post_id
           WHERE c.id = %s""",
        (comment_id,),
        one=True,
    )
    if not row:
        return error("Comment not found.", 404)
    if session["user_id"] not in (row["comment_owner"], row["post_owner"]):
        return error("You cannot delete this comment.", 403)
    db.execute("DELETE FROM comments WHERE id = %s", (comment_id,))
    return jsonify({"message": "Comment deleted."})


# ------------------------------------------------------------------ errors
@app.errorhandler(MySQLError)
def database_error(exc):
    app.logger.exception("Database error: %s", exc)
    return error("Database error. Make sure MySQL (WAMP) is running and your .env is correct.", 500)


@app.errorhandler(404)
def not_found(_exc):
    if request.path.startswith("/api/"):
        return error("Not found.", 404)
    return "Page not found", 404


if __name__ == "__main__":
    app.run(debug=True)
