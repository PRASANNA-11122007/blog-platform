"""Creates the tables from schema.sql (and the database too, if it is missing).
Works for local WAMP MySQL and for a cloud database such as TiDB Cloud.
Run once:  python init_db.py"""
import os

import pymysql

import db

path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "schema.sql")
with open(path, encoding="utf-8") as f:
    statements = [s.strip() for s in f.read().split(";") if s.strip()]

db_name = os.getenv("DB_NAME", "blog_platform")

try:
    conn = db.get_connection()
except pymysql.err.OperationalError as exc:
    if exc.args and exc.args[0] == 1049:  # database does not exist yet
        tmp = db.get_connection(with_database=False)
        with tmp.cursor() as cur:
            cur.execute(f"CREATE DATABASE `{db_name}` CHARACTER SET utf8mb4")
        tmp.close()
        conn = db.get_connection()
    else:
        raise

try:
    with conn.cursor() as cur:
        for stmt in statements:
            head = stmt.upper()
            if head.startswith("CREATE DATABASE") or head.startswith("USE "):
                continue  # database already selected by the connection
            cur.execute(stmt)
    print("Tables are ready in database:", db_name)
finally:
    conn.close()
