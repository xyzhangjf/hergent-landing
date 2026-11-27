#!/usr/bin/env python3
"""v975：给客户档案加「附件」四端点（照抄员工档案那套带归属校验的实现）。

为什么不用通用 /api/attachments/{ref_type}/{ref_id}：
    那套**只校验登录**，换个 ref_id 就能读到别家客户的证照。
    员工档案 v706 已因此专门做了一套 /api/employees/{eid}/attachments，
    客户证照上是法人姓名与门店地址，同样的口子不能开第二次。

用法（在 /opt/hergent-erp 下）：
    python3 patch-contact-attachments.py --dry-run   # 只看会插到哪
    python3 patch-contact-attachments.py            # 真写（自动备份 + py_compile）
"""
import shutil
import subprocess
import sys
import time
from pathlib import Path

ANCHOR = '@app.post("/api/csp-report")'
TARGET = Path("server.py")

BLOCK = '''# === v975: 客户档案附件（营业执照 / 食品经营许可证 / 门店照片）===
# 🔴 为什么另开一组而不是复用通用 `/api/attachments/{ref_type}/{ref_id}`：
#    通用那套**只校验登录**，知道 ref_id 就能读别人客户的证照（上面有法人姓名、
#    门店地址、许可证号）。员工档案 v706 已因此专门做了一套带归属校验的端点，
#    客户证照属同一类 PII，同一口径。
# 🔴 为什么读「附件是否真属于该客户」时全回 404 而不是 403：403 等于告诉对方
#    「这个 aid 存在，只是不属于你」，仍然泄漏了 aid 的存在性。
CONTACT_ATTACH_REF = "contact"
CONTACT_ATTACH_MAX_MB = 10


def _contact_attach_guard(cid, aid):
    """客户附件「下载 / 删除」共用护栏：客户存在 + 附件存在 + 附件真属于该客户。"""
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    att = db.attachment_get_one(aid)
    if not att:
        raise HTTPException(404, "附件不存在")
    if (str(att.get("ref_type") or "") != CONTACT_ATTACH_REF
            or int(att.get("ref_id") or 0) != int(cid)):
        raise HTTPException(404, "附件不存在")
    return att


@app.get("/api/contacts/{cid}/attachments")
def contact_attachments_list(cid: int, request: Request):
    """某客户的附件列表。"""
    _auth(request)
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    items = db.get_attachments(CONTACT_ATTACH_REF, cid) or []
    return {"success": True, "items": items, "count": len(items),
            "max_mb": CONTACT_ATTACH_MAX_MB}


@app.post("/api/contacts/{cid}/attachments")
async def contact_attachment_upload(cid: int, request: Request):
    """上传一个附件到该客户档案。

    🔴 内容校验走 `upload_security.validate_attachment_upload`（**按文件头嗅探**，
       不信扩展名）⇒ 把 `.exe` 改名 `.jpg` 会被拒。
    """
    u = _auth(request)
    import base64
    from upload_security import validate_attachment_upload
    if not db.contact_get(cid):
        raise HTTPException(404, "客户不存在")
    body = await _json_body(request)
    fn = str(body.get("filename") or "").strip()
    if not fn:
        raise HTTPException(400, "文件名不能为空")
    try:
        data = validate_attachment_upload(fn, body.get("data_b64") or "")
    except HTTPException:
        raise                      # 它已带对用户可读的原因（大小 / 类型）
    except Exception as e:         # noqa: BLE001
        raise HTTPException(400, f"附件校验失败：{e}")
    try:
        aid = db.attachment_create(CONTACT_ATTACH_REF, cid, fn,
                                   base64.b64encode(data).decode(),
                                   str(u.get("id") or ""))
    except ValueError as e:        # 扩展名 / 大小不合格 ⇒ 400，别变 500
        raise HTTPException(400, str(e))
    return {"success": True, "id": aid}


@app.get("/api/contacts/{cid}/attachments/{aid}/download")
def contact_attachment_download(cid: int, aid: int, request: Request):
    """下载附件。**先过归属护栏**，再按 `file_path` 定位文件。"""
    _auth(request)
    import os
    from fastapi.responses import FileResponse, Response
    att = _contact_attach_guard(cid, aid)
    # 不信库里的字符串：`file_path` 若被塞 `../../etc/passwd`，直接 join 能读到库外文件。
    root = os.path.realpath(os.path.join(os.path.dirname(__file__), "static"))
    fpath = os.path.realpath(os.path.join(root, str(att.get("file_path") or "").lstrip("/")))
    if not fpath.startswith(root + os.sep):
        raise HTTPException(404, "附件不存在")
    if os.path.isfile(fpath):
        return FileResponse(fpath, filename=att.get("filename") or "file")
    return Response(content=b"", status_code=404)


@app.delete("/api/contacts/{cid}/attachments/{aid}")
def contact_attachment_delete(cid: int, aid: int, request: Request):
    """删除附件行（盘上文件由 `attachment_delete` 判断是否还有别的行引用后再删）。"""
    _auth(request)
    _contact_attach_guard(cid, aid)
    db.attachment_delete(aid)
    return {"success": True}


'''


def main():
    dry = "--dry-run" in sys.argv
    if not TARGET.exists():
        sys.exit("找不到 server.py，请在 /opt/hergent-erp 下执行")
    src = TARGET.read_text(encoding="utf-8")

    n = src.count(ANCHOR)
    if n != 1:
        sys.exit(f"锚点出现 {n} 次（要求恰好 1 次），拒绝改动")

    if "CONTACT_ATTACH_REF" in src:
        sys.exit("已存在 CONTACT_ATTACH_REF，疑似已打过补丁，拒绝重复插入")

    idx = src.index(ANCHOR)
    out = src[:idx] + BLOCK + src[idx:]

    # py_compile 先验：语法不过就不落盘
    tmp = Path("_patch_check.py")
    tmp.write_text(out, encoding="utf-8")
    r = subprocess.run([sys.executable, "-m", "py_compile", str(tmp)],
                       capture_output=True, text=True)
    if r.returncode != 0:
        tmp.unlink(missing_ok=True)
        sys.exit("语法检查失败，未写入：\n" + r.stderr)
    tmp.unlink(missing_ok=True)

    if dry:
        print(f"[dry-run] 将在第 {src[:idx].count(chr(10)) + 1} 行前插入 {len(BLOCK.splitlines())} 行")
        print("[dry-run] 语法检查通过，未写入")
        return

    bak = f"server.py.bak-v975-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(TARGET, bak)
    TARGET.write_text(out, encoding="utf-8")
    print(f"已写入 server.py（{len(out.splitlines())} 行），备份：{bak}")
    for c in ("CONTACT_ATTACH_REF", "_contact_attach_guard",
              "/api/contacts/{cid}/attachments"):
        print(f"  校验 {c}: {out.count(c)} 处")


if __name__ == "__main__":
    main()
