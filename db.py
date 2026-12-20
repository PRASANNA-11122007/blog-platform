"""Small database helper. Every query uses %s placeholders (parameterized),
which protects the app from SQL injection."""
import os

import pymysql
from dotenv import load_dotenv
from pymysql.cursors import DictCursor

load_dotenv()


def get_connection(with_database=True):
    options = {}
    # Cloud databases (TiDB Cloud etc.) need an encrypted connection.
    if os.getenv("DB_SSL", "false").lower() in ("1", "true", "yes"):
        options["ssl"] = {"ca": os.getenv("DB_SSL_CA", "/etc/ssl/certs/ca-certificates.crt")}

    return pymysql.connect(
        host=os.getenv("DB_HOST", "localhost"),
        port=int(os.getenv("DB_PORT", "3306")),
        user=os.getenv("DB_USER", "root"),
        password=os.getenv("DB_PASSWORD", ""),
        database=os.getenv("DB_NAME", "blog_platform") if with_database else None,
        charset="utf8mb4",
        cursorclass=DictCursor,
        autocommit=True,
        **options,
    )


def query(sql, params=(), one=False):
    """Run a SELECT. Returns one row (or None) if one=True, else a list of rows."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchone() if one else cur.fetchall()
    finally:
        conn.close()


def execute(sql, params=()):
    """Run INSERT / UPDATE / DELETE. Returns the new row id (for inserts)."""
    conn = get_connection()
    try:
        with conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.lastrowid
    finally:
        conn.close()
