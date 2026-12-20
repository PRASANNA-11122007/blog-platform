# DevBlog: Blog Platform with Comments

A full-stack blogging platform where users can register, log in, create/edit/delete posts and comment on them.

**Stack:** HTML5, CSS3, JavaScript (frontend) | Python Flask (REST API) | MySQL (database)

## Features

- User registration, login and logout (passwords hashed, session based)
- Create, edit and delete your own blog posts
- Comment section (comment owner or post owner can delete a comment)
- Search and pagination on the post list
- RESTful JSON API with validation and parameterized SQL queries
- Responsive dark UI with a mobile menu

## Project structure

```
blog-platform/
├── app.py              # Flask app and REST API routes
├── db.py               # MySQL connection helpers
├── init_db.py          # Creates the database and tables
├── schema.sql          # Database schema
├── requirements.txt
├── .env.example        # Copy to .env and edit
├── .gitignore
├── templates/
│   └── index.html
└── static/
    ├── css/style.css
    └── js/app.js
```

## Setup (Windows 11 + WAMP)

1. Start **WAMP** and wait until the icon turns green.
2. Open a terminal in the project folder and create a virtual environment:
   ```
   python -m venv venv
   venv\Scripts\activate
   pip install -r requirements.txt
   ```
3. Copy `.env.example` to `.env` and set your values (WAMP default: user `root`, empty password).
4. Create the database and tables:
   ```
   python init_db.py
   ```
   (Alternative: open phpMyAdmin, click **Import**, and upload `schema.sql`.)
5. Run the app:
   ```
   python app.py
   ```
6. Open http://127.0.0.1:5000

## REST API

| Method | Endpoint | Auth | Description |
|---|---|---|---|
| POST | /api/register | No | Create account |
| POST | /api/login | No | Log in |
| POST | /api/logout | Yes | Log out |
| GET | /api/me | No | Current user |
| GET | /api/posts?page=1&q=text | No | List posts |
| GET | /api/posts/:id | No | Single post |
| POST | /api/posts | Yes | Create post |
| PUT | /api/posts/:id | Owner | Update post |
| DELETE | /api/posts/:id | Owner | Delete post |
| GET | /api/posts/:id/comments | No | List comments |
| POST | /api/posts/:id/comments | Yes | Add comment |
| DELETE | /api/comments/:id | Owner | Delete comment |

Write requests (POST/PUT/DELETE) must send the header `X-Requested-With: XMLHttpRequest` (the frontend does this automatically).

## Security notes

- Passwords are hashed with Werkzeug (never stored in plain text)
- All SQL uses parameterized queries
- User text is escaped before display (prevents XSS)
- Secrets live in `.env`, which is excluded from Git

## Author

Prasanna P | SRM TRP Engineering College | Thiranex Internship
