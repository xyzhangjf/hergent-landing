"""Hergent ERP DB — modularized from erp_db.py"""

from db.connection import _connect, get_db, set_tenant_context, get_tenant_context, DB_PATH, DB_DIR
from db.indexes import _create_indexes

# Re-export for backward compatibility with server.py's "import erp_db as db"
__all__ = ['_connect', 'get_db', 'set_tenant_context', 'get_tenant_context', 'DB_PATH', 'DB_DIR', '_create_indexes']
