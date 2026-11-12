# -*- coding: utf-8 -*-
"""多级可配审批流 HTTP 层（P1-2，v525）。

端点（均挂载 /api/approvals）：
- POST /{doc_type}/{oid}/submit   提交审核（创建人，draft→pending_approval）
- POST /{doc_type}/{oid}/approve  当前节点审批人通过（comment 可选）
- POST /{doc_type}/{oid}/reject   当前节点审批人驳回（reason 可选）
- GET  /pending                   当前用户待审清单（跨单据类型）
- GET  /flows                     读取全部单据类型审批链（admin）
- PUT  /flows/{doc_type}          配置某单据类型审批链（admin）

doc_type ∈ {purchase, sale, transfer, return}。
审批人资格由节点 role 与当前用户 role 比对（admin/boss 恒可审），与既有
inventory:update 权限解耦——这样「主管审」不会被迫给主管开改删权限。
"""
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from core import _auth, _admin
from db.queries import approvals as appr

router = APIRouter(prefix='/api/approvals', tags=['approvals'])


def _u(request: Request):
    return _auth(request)


def _err(msg, code=400):
    return JSONResponse(status_code=code, content={'error': msg})


@router.post('/{doc_type}/{oid}/submit')
def submit(doc_type: str, oid: int, request: Request):
    u = _u(request)
    r = appr.submit_for_approval(doc_type, oid, str(u.get('id', '')), u.get('display_name') or u.get('username', ''))
    return r if 'error' not in r else _err(r['error'])


@router.post('/{doc_type}/{oid}/approve')
async def approve(doc_type: str, oid: int, request: Request):
    u = _u(request)
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    comment = (body.get('comment') or request.query_params.get('comment') or '')
    r = appr.approve_step(doc_type, oid, str(u.get('id', '')), u.get('role', ''),
                          u.get('display_name') or u.get('username', ''), comment)
    return r if 'error' not in r else _err(r['error'])


@router.post('/{doc_type}/{oid}/reject')
async def reject(doc_type: str, oid: int, request: Request):
    u = _u(request)
    body = {}
    try:
        body = await request.json()
    except Exception:
        pass
    reason = (body.get('reason') or request.query_params.get('reason') or '')
    r = appr.reject_step(doc_type, oid, str(u.get('id', '')), u.get('role', ''),
                         u.get('display_name') or u.get('username', ''), reason)
    return r if 'error' not in r else _err(r['error'])


@router.get('/pending')
def pending(request: Request, doc_type: str = None):
    u = _u(request)
    return appr.pending_for_user(u.get('role', ''), doc_type)


@router.get('/flows')
def get_flows(request: Request):
    _admin(request)
    return appr.list_flows()


@router.put('/flows/{doc_type}')
async def put_flow(doc_type: str, request: Request):
    _admin(request)
    try:
        body = await request.json()
    except Exception:
        return _err('请求体需为 JSON')
    nodes = body.get('nodes')
    if not isinstance(nodes, list):
        return _err('nodes 必须是数组')
    return appr.set_flow(doc_type, nodes)
