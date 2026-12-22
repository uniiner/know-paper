import json, papers, research, knowledge
from starlette.concurrency import run_in_threadpool
import hashlib, hmac, os, secrets, sqlite3, time
from contextlib import closing
from datetime import date
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.trustedhost import TrustedHostMiddleware

import threading
import httpx
from contextlib import asynccontextmanager
import tutor


def enqueue(c, pid, stage):
    c.execute("""INSERT INTO analysis(pid,stage,status) VALUES(?,?,'queued')
                 ON CONFLICT(pid,stage) DO UPDATE SET status='queued',error=NULL
                 WHERE status='failed'""", (pid,stage))


def process(c):
    row = c.execute("""SELECT pid,stage,content FROM analysis JOIN papers ON papers.id=pid
                       WHERE status='queued' ORDER BY stage='course' DESC,analysis.rowid LIMIT 1""").fetchone()
    if not row:
        return False
    pid, stage, content = row
    if not c.execute("UPDATE analysis SET status='running' WHERE pid=? AND stage=? AND status='queued'",(pid,stage)).rowcount:
        return True
    try:
        overview = None
        if stage in ('course','deep'):
            saved = c.execute("SELECT result FROM analysis WHERE pid=? AND stage='overview'", (pid,)).fetchone()
            overview = json.loads(saved[0])['data']
        result = tutor.generate(stage,json.loads(content),overview)
        c.execute("UPDATE analysis SET status='ready',result=? WHERE pid=? AND stage=?",
                  (json.dumps(result,ensure_ascii=False),pid,stage))
        return True
    except httpx.HTTPStatusError as exc:
        error = '请检查 Ollama 是否已安装模型 '+tutor.MODEL+'（HTTP '+str(exc.response.status_code)+'）'
    except httpx.HTTPError:
        error = '本地 Ollama 无法连接或超时，请确认服务已启动。'
    except (KeyError, ValueError):
        error = '本次输出未通过格式检查，请重新生成。'
    except Exception:
        error = '本地分析失败，请检查模型和可用内存后重试。'
    c.execute("UPDATE analysis SET status='failed',error=? WHERE pid=? AND stage=?", (error,pid,stage))
    return True


def worker(stop):
    with closing(connect()) as c:
        c.execute("UPDATE analysis SET status='queued' WHERE status='running'")
        while not stop.is_set():
            if not process(c):
                stop.wait(1)


@asynccontextmanager
async def lifespan(app):
    stop = threading.Event()
    threading.Thread(target=worker,args=(stop,),daemon=True).start()
    try:
        yield
    finally:
        stop.set()

root = Path(__file__).parent
db = os.getenv("ZHIYAN_DB", str(root / "local.sqlite3"))
app = FastAPI(lifespan=lifespan)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1"])


def connect():
    return sqlite3.connect(db, isolation_level=None)


with closing(connect()) as c:
    c.executescript("""
    CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT UNIQUE COLLATE NOCASE, salt BLOB, digest BLOB);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, uid INTEGER, expires REAL);
    CREATE TABLE IF NOT EXISTS papers(id INTEGER PRIMARY KEY, uid INTEGER, title TEXT, kind TEXT,
        source TEXT, units INTEGER, content TEXT, original BLOB, checksum BLOB, UNIQUE(uid,checksum));
    CREATE TABLE IF NOT EXISTS idea_meta(iid INTEGER PRIMARY KEY,title TEXT,tags TEXT,pid INTEGER);
    CREATE TABLE IF NOT EXISTS searches(id INTEGER PRIMARY KEY,iid INTEGER,day TEXT,data TEXT);
    CREATE TABLE IF NOT EXISTS labels(pid INTEGER PRIMARY KEY,folder TEXT DEFAULT '',tags TEXT DEFAULT '',
        favorite INTEGER DEFAULT 0,seconds INTEGER DEFAULT 0);
    CREATE TABLE IF NOT EXISTS reviews(pid INTEGER,topic INTEGER,due TEXT,streak INTEGER,correct INTEGER,total INTEGER,mistakes INTEGER,PRIMARY KEY(pid,topic));
    CREATE TABLE IF NOT EXISTS graded(pid INTEGER,attempt TEXT,PRIMARY KEY(pid,attempt));
    CREATE TABLE IF NOT EXISTS chats(pid INTEGER,turn TEXT);
    CREATE TABLE IF NOT EXISTS translations(pid INTEGER,page INTEGER,text TEXT,PRIMARY KEY(pid,page));
    CREATE TABLE IF NOT EXISTS concepts(pid INTEGER,section INTEGER,term TEXT,data TEXT,
        PRIMARY KEY(pid,section,term));
    CREATE TABLE IF NOT EXISTS analysis(pid INTEGER,stage TEXT,status TEXT,result TEXT,error TEXT,
        PRIMARY KEY(pid,stage));
    CREATE TRIGGER IF NOT EXISTS schedule_overview AFTER INSERT ON papers BEGIN
        INSERT INTO analysis(pid,stage,status) VALUES(new.id,'overview','queued');
    END;
    CREATE TABLE IF NOT EXISTS ideas(id INTEGER PRIMARY KEY, uid INTEGER, body TEXT);
    CREATE TABLE IF NOT EXISTS days(uid INTEGER, day TEXT, seconds INTEGER DEFAULT 0, tick INTEGER DEFAULT 0,
        signed INTEGER DEFAULT 0, PRIMARY KEY(uid,day));
    """)


class Credentials(BaseModel):
    name: str = Field(pattern=r"^[a-zA-Z0-9_一-龥]{2,20}$")
    password: str = Field(min_length=8, max_length=128)


def digest(password, salt):
    return hashlib.scrypt(password.encode(), salt=salt, n=32768, r=8, p=3, maxmem=67108864)


@app.post("/api/auth/{mode}")
def auth(mode: str, req: Request, res: Response, data: Credentials | None = None):
    with closing(connect()) as c:
        if mode == "logout":
            c.execute("DELETE FROM sessions WHERE token=?", (req.cookies.get("sid"),))
            res.delete_cookie("sid")
            return {}
        if not data or mode not in ("register", "login"):
            raise HTTPException(400, "请填写账号和密码")
        if mode == "register":
            salt = secrets.token_bytes(16)
            try:
                uid = c.execute("INSERT INTO users(name,salt,digest) VALUES(?,?,?)",
                                (data.name, salt, digest(data.password, salt))).lastrowid
            except sqlite3.IntegrityError:
                raise HTTPException(409, "账号已存在")
        else:
            row = c.execute("SELECT id,salt,digest FROM users WHERE name=?", (data.name,)).fetchone()
            if not row or not hmac.compare_digest(row[2], digest(data.password, row[1])):
                raise HTTPException(401, "账号或密码不正确")
            uid = row[0]
        token = secrets.token_urlsafe(32)
        c.execute("INSERT INTO sessions VALUES(?,?,?)", (token, uid, time.time()+604800))
        res.set_cookie("sid", token, httponly=True, samesite="strict", max_age=604800)
        return {}


class Action(BaseModel):
    pid: int = 0
    action: str
    owner: int
    body: str = Field(default="", max_length=4000)


@app.get("/api/space")
@app.post("/api/space")
def space(req: Request, res: Response, data: Action | None = None):
    res.headers["Cache-Control"] = "no-store"
    day = date.today().isoformat()
    now = int(time.time())
    with closing(connect()) as c:
        uid, name = account(c, req)
        if data:
            if req.method != "POST" or data.owner != uid:
                raise HTTPException(409, "空间已切换，请刷新页面")
            if data.action == "idea" and data.body.strip():
                c.execute("INSERT INTO ideas(uid,body) VALUES(?,?)", (uid, data.body.strip()))
            elif data.action in ("start", "tick", "stop"):
                if data.pid and not c.execute("SELECT 1 FROM papers WHERE id=? AND uid=?",(data.pid,uid)).fetchone():
                    raise HTTPException(404,"论文不存在")
                c.execute("BEGIN IMMEDIATE")
                c.execute("INSERT OR IGNORE INTO days(uid,day) VALUES(?,?)", (uid, day))
                tick=c.execute("SELECT tick FROM days WHERE uid=? AND day=?",(uid,day)).fetchone()[0]
                delta=now-tick if data.action!="start" and 0<now-tick<=20 else 0
                c.execute("UPDATE days SET seconds=seconds+?,tick=? WHERE uid=? AND day=?",
                          (delta,0 if data.action=="stop" else now,uid,day))
                if data.pid and delta:
                    c.execute("""INSERT INTO labels(pid,seconds) VALUES(?,?) ON CONFLICT(pid)
                                 DO UPDATE SET seconds=seconds+excluded.seconds""",(data.pid,delta))
                c.commit()
            elif data.action == "sign":
                if not c.execute("UPDATE days SET signed=1 WHERE uid=? AND day=? AND seconds>=1800 AND signed=0",
                                 (uid, day)).rowcount:
                    raise HTTPException(400, "请先累计学习满 30 分钟，且每天只能签到一次")
            else:
                raise HTTPException(400, "请检查输入")
        seconds, signed = c.execute("SELECT seconds,signed FROM days WHERE uid=? AND day=?", (uid, day)).fetchone() or (0,0)
        ideas = [r[0] for r in c.execute("SELECT body FROM ideas WHERE uid=? ORDER BY id DESC", (uid,))]
        signed_days=[r[0] for r in c.execute("SELECT day FROM days WHERE uid=? AND signed=1 ORDER BY day DESC",(uid,))]
        return dict(signedDays=signed_days,uid=uid, name=name, ideas=ideas, seconds=seconds, signed=signed)


def account(c, req):
    return c.execute("""SELECT users.id,name FROM users JOIN sessions ON users.id=uid
                        WHERE token=? AND expires>?""", (req.cookies.get("sid"), time.time())).fetchone() or (0, "本地空间")


@app.get("/api/papers")
def library(req: Request, res: Response):
    res.headers["Cache-Control"] = "no-store"
    with closing(connect()) as c:
        uid, _ = account(c, req)
        c.row_factory = sqlite3.Row
        return [dict(row) for row in c.execute(
            """SELECT id,title,kind,source,units,a.status AS overview,b.status AS course,
            coalesce(l.seconds,0) seconds,coalesce(l.folder,'') folder,coalesce(l.tags,'') tags,coalesce(l.favorite,0) favorite FROM papers
            LEFT JOIN labels l ON l.pid=id
            LEFT JOIN analysis a ON a.pid=id AND a.stage='overview'
            LEFT JOIN analysis b ON b.pid=id AND b.stage='course' WHERE uid=? ORDER BY id DESC""", (uid,))]


@app.post("/api/papers")
async def upload(req: Request, owner: int, filename: str = "", link: str = ""):
    with closing(connect()) as c:
        if owner != account(c, req)[0]:
            raise HTTPException(409, "空间已切换，请刷新页面")
    if link:
        kind = "arXiv"
        source, raw = await run_in_threadpool(papers.download, link)
    else:
        source = Path(filename).name
        kind = Path(source).suffix[1:].upper()
        if kind not in ("PDF", "DOCX"):
            raise HTTPException(400, "请选择 PDF 或 DOCX 文件，旧版 DOC 请先另存为 DOCX")
        buf = bytearray()
        async for chunk in req.stream():
            buf.extend(chunk)
            if len(buf) > papers.LIMIT:
                raise HTTPException(413, "论文超过 32 MB")
        raw = bytes(buf)
    title, sections = await run_in_threadpool(papers.extract, raw, kind)
    with closing(connect()) as c:
        cursor = c.execute("""INSERT OR IGNORE INTO papers(uid,title,kind,source,units,content,original,checksum)
            VALUES(?,?,?,?,?,?,?,?)""", (owner, title or source, kind, source, len(sections),
            json.dumps(sections, ensure_ascii=False), raw, hashlib.sha256(raw).digest()))
        if not cursor.rowcount:
            raise HTTPException(409, "此论文已在当前论文集中")
        return {"id": cursor.lastrowid}


@app.get("/api/papers/{pid}")
def read_paper(pid: int, req: Request, original: bool = False):
    with closing(connect()) as c:
        uid, _ = account(c, req)
        column = "original" if original else "content"
        row = c.execute(f"SELECT kind,{column} FROM papers WHERE id=? AND uid=?", (pid, uid)).fetchone()
        if not row:
            raise HTTPException(404, "论文不存在或不属于当前空间")
    headers = {"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff"}
    if not original:
        return Response(row[1], media_type="application/json", headers=headers)
    if row[0] == "DOCX":
        headers["Content-Disposition"] = f'attachment; filename="paper-{pid}.docx"'
        return Response(row[1], media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document", headers=headers)
    return Response(row[1], media_type="application/pdf", headers=headers)


@app.get("/api/papers/{pid}/study")
def study(pid: int, req: Request, res: Response):
    res.headers["Cache-Control"] = "no-store"
    with closing(connect()) as c:
        uid, _ = account(c, req)
        paper=c.execute("SELECT content FROM papers WHERE id=? AND uid=?",(pid,uid)).fetchone()
        if not paper:
            raise HTTPException(404,"论文不存在或不属于当前空间")
        rows=c.execute("SELECT stage,status,error,result FROM analysis WHERE pid=?",(pid,)).fetchall()
        state={stage:dict(status=status,error=error,**json.loads(result or '{}')) for stage,status,error,result in rows}
        if state.get('overview',{}).get('status')=='ready':
            state['source']=tutor.excerpts(json.loads(paper[0]))
        return state


@app.post("/api/papers/{pid}/study/{stage}")
def start_study(pid: int, stage: str, req: Request):
    with closing(connect()) as c:
        uid, _ = account(c, req)
        if not c.execute("SELECT 1 FROM papers WHERE id=? AND uid=?",(pid,uid)).fetchone():
            raise HTTPException(404,"论文不存在或不属于当前空间")
        if stage not in ('overview','course','deep'):
            raise HTTPException(400,"未知阶段")
        if stage in ('course','deep') and not c.execute("SELECT 1 FROM analysis WHERE pid=? AND stage='overview' AND status='ready'",(pid,)).fetchone():
            raise HTTPException(409,"请先完成论文导读")
        enqueue(c,pid,stage)
        return {"ok":True}

class Prompt(BaseModel):
    text: str = Field(min_length=1,max_length=800)


def owned(c,req,pid):
    uid,_=account(c,req)
    row=c.execute("SELECT content FROM papers WHERE id=? AND uid=?",(pid,uid)).fetchone()
    if not row:
        raise HTTPException(404,"无法访问这篇论文")
    return json.loads(row[0])


def checked(function,*args):
    try:
        return function(*args)
    except httpx.HTTPError:
        raise HTTPException(503,"请确认 Ollama 与本地模型可用后重试")
    except (ValueError,KeyError):
        raise HTTPException(502,"模型输出不完整，请重试")


@app.get("/api/papers/{pid}/pages/{page}")
def pdf_page(pid:int,page:int,req:Request):
    with closing(connect()) as c:
        uid,_=account(c,req)
        row=c.execute("SELECT original FROM papers WHERE id=? AND uid=? AND kind!='DOCX'",(pid,uid)).fetchone()
    if not row:raise HTTPException(404,"无法访问这篇论文")
    with papers.pdf_lock, papers.pymupdf.open(stream=row[0],filetype="pdf") as doc:
        if not 1<=page<=len(doc):raise HTTPException(404,"页码不存在")
        sheet=doc[page-1]
        scale=min(1800/sheet.rect.width,2600/sheet.rect.height)
        image=sheet.get_pixmap(matrix=papers.pymupdf.Matrix(scale,scale)).tobytes("png")
    return Response(image,media_type="image/png",headers={"Cache-Control":"private, no-store"})


@app.post("/api/papers/{pid}/pages/{page}/translate")
def translate_page(pid:int,page:int,req:Request):
    with closing(connect()) as c:
        pages=owned(c,req,pid)
        if not 1<=page<=len(pages):raise HTTPException(404,"页码不存在")
        source=pages[page-1].strip()
        if not source:raise HTTPException(400,"此页没有可提取的文字")
        row=c.execute("SELECT text FROM translations WHERE pid=? AND page=?",(pid,page)).fetchone()
        if row:return {"text":row[0]}
        text=checked(tutor.translate,source)
        c.execute("INSERT OR IGNORE INTO translations VALUES(?,?,?)",(pid,page,text))
        return {"text":text}


@app.get("/api/papers/{pid}/knowledge")
def knowledge_tree(pid:int,req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        pages=owned(c,req,pid)
        tree=[v for v in knowledge.outline(pages) if not v.get("stop")]
        for i,t,data in c.execute("SELECT section,term,data FROM concepts WHERE pid=?",(pid,)):
            if i<len(tree):
                if t:tree[i].setdefault("notes",{})[t]=json.loads(data)
                else:tree[i]["terms"]=json.loads(data)
        return tree


class Node(BaseModel):
    section:int=Field(ge=0)
    term:str=Field(default="",max_length=80)


@app.post("/api/papers/{pid}/knowledge")
def knowledge_node(pid:int,req:Request,node:Node):
    i,t=node.section,node.term
    with closing(connect()) as c:
        pages=owned(c,req,pid)
        tree=knowledge.outline(pages)
        if i>=len(tree) or tree[i].get("stop"):
            raise HTTPException(404,"章节不存在")
        saved={key:json.loads(data) for key,data in c.execute(
            "SELECT term,data FROM concepts WHERE pid=? AND section=?",(pid,i))}
        if t in saved:return saved[t]
        root=any(x["name"]==t for x in saved.get("",[]))
        if t and not (root or
                      any(t in data["prerequisites"] or t in data["meaning"] or t in data["example"] for key,data in saved.items() if key)):
            raise HTTPException(400,"请从本节术语或前置知识中选择")
        parts=list(knowledge.blocks(pages,tree,i))
        if not parts:raise HTTPException(400,"本节没有可提取的文字")
        data=checked(knowledge.explain,t,parts,root) if t else checked(knowledge.extract,parts)
        c.execute("INSERT OR IGNORE INTO concepts VALUES(?,?,?,?)",(pid,i,t,json.dumps(data,ensure_ascii=False)))
        return json.loads(c.execute("SELECT data FROM concepts WHERE pid=? AND section=? AND term=?",(pid,i,t)).fetchone()[0])


@app.get("/api/papers/{pid}/chat")
def history(pid:int,req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        owned(c,req,pid)
        return [json.loads(row[0]) for row in c.execute("SELECT turn FROM chats WHERE pid=? ORDER BY rowid",(pid,))]


@app.post("/api/papers/{pid}/chat")
def chat(pid:int,req:Request,prompt:Prompt):
    with closing(connect()) as c:
        pages=owned(c,req,pid)
        recent=[json.loads(r[0]) for r in c.execute("SELECT turn FROM chats WHERE pid=? ORDER BY rowid DESC LIMIT 3",(pid,))]
        context=recent[::-1]
        item=dict(question=prompt.text,**checked(tutor.ask,pages,prompt.text,context))
        c.execute("INSERT INTO chats VALUES(?,?)",(pid,json.dumps(item,ensure_ascii=False)))
        return item

class Passage(BaseModel):
    page: int = Field(ge=1)
    text: str = Field(min_length=1,max_length=1800)
    mode: str


@app.post("/api/papers/{pid}/explain")
def explain(pid:int,req:Request,data:Passage):
    with closing(connect()) as c:
        pages=owned(c,req,pid)
    if (data.mode not in tutor.reading_tasks or data.page>len(pages)
        or not data.text.strip() or data.text not in pages[data.page-1]):
        raise HTTPException(400,"请重新选择当前论文中的原文段落")
    return checked(tutor.explain,data.text,data.mode)


class Thought(Prompt):
    topic: int = Field(ge=0,le=2)


@app.post("/api/papers/{pid}/coach")
def coach(pid:int,req:Request,data:Thought):
    with closing(connect()) as c:
        pages=owned(c,req,pid)
    if not data.text.strip():
        raise HTTPException(400,"请先写下你的想法")
    return checked(tutor.coach,pages,data.topic,data.text.strip())


@app.post("/api/papers/{pid}/summary")
def summary(pid:int, req:Request, prompt:Prompt):
    import re
    sentence=prompt.text.strip()
    if not sentence or len(sentence)>240 or re.search(r'[。！？!?]|(?<!\d)\.\s|\n',sentence.rstrip('。！？!?.')):
        raise HTTPException(400,"请用一句话概括，最多 240 个字符")
    with closing(connect()) as c:
        pages=owned(c,req,pid)
        return checked(tutor.evaluate,pages,sentence)

class Submission(BaseModel):
    answers: dict[int,int]
    attempt: str = Field(min_length=1,max_length=80)


def review_questions(c,pid):
    row=c.execute("SELECT result FROM analysis WHERE pid=? AND stage='course' AND status='ready'",(pid,)).fetchone()
    if not row:
        raise HTTPException(409,"请先生成论文微课")
    base=json.loads(row[0])["data"]["lessons"]
    extra=c.execute("SELECT result FROM analysis WHERE pid=? AND stage='deep' AND status='ready'",(pid,)).fetchone()
    if extra:
        base.extend(json.loads(extra[0])['data']['questions'])
    return base


@app.get("/api/review")
def review_list(req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        uid,_=account(c,req)
        rows=c.execute("""SELECT p.id,p.title FROM papers p JOIN analysis a ON a.pid=p.id
                          WHERE p.uid=? AND a.stage='course' AND a.status='ready' ORDER BY p.id DESC""",(uid,))
        result=[]
        for pid,title in rows:
            lessons=review_questions(c,pid)
            for i,q in enumerate(lessons):
                record=c.execute("SELECT due,streak,correct,total,mistakes FROM reviews WHERE pid=? AND topic=?",(pid,i)).fetchone()
                due,streak,correct,total,mistakes=record or (date.today().isoformat(),0,0,0,0)
                q.update(due=due,today=due<=date.today().isoformat(),streak=streak,correct=correct,total=total,mistakes=mistakes)
            result.append(dict(id=pid,title=title,lessons=lessons))
        return result


@app.post("/api/papers/{pid}/review")
def grade_review(pid:int,req:Request,data:Submission):
    from datetime import timedelta
    with closing(connect()) as c:
        owned(c,req,pid)
        lessons=review_questions(c,pid)
        if not data.answers or any(not 0<=i<len(lessons) or not 0<=v<=len(lessons[i]["options"]) for i,v in data.answers.items()):
            raise HTTPException(400,"答题数据不完整")
        c.execute("BEGIN IMMEDIATE")
        if not c.execute("INSERT OR IGNORE INTO graded VALUES(?,?)",(pid,data.attempt)).rowcount:
            c.rollback()
            return {"saved":True}
        for i,v in data.answers.items():
            ok=int(v==lessons[i]["answer"])
            old=c.execute("SELECT streak,correct,total,mistakes FROM reviews WHERE pid=? AND topic=?",(pid,i)).fetchone()
            streak,correct,total,mistakes=old or (0,0,0,0)
            streak=streak+1 if ok else 0
            due=date.today()+timedelta(days=[1,1,3,7,15,30][min(streak,5)])
            c.execute("INSERT OR REPLACE INTO reviews VALUES(?,?,?,?,?,?,?)",
                      (pid,i,due.isoformat(),streak,correct+ok,total+1,mistakes+1-ok))
        c.commit()
        return {"saved":True}

class Idea(BaseModel):
    owner:int
    id:int=0
    title:str=Field(max_length=160)
    body:str=Field(min_length=1,max_length=4000)
    tags:str=Field(max_length=300)
    pid:int=0


@app.get("/api/ideas")
def ideas(req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        uid,_=account(c,req)
        c.row_factory=sqlite3.Row
        return [dict(r) for r in c.execute("""SELECT i.id,i.body,coalesce(m.title,'') AS title,
            coalesce(m.pid,0) AS pid,coalesce(m.tags,'') AS tags FROM ideas i
            LEFT JOIN idea_meta m ON i.id=m.iid WHERE i.uid=? ORDER BY i.id DESC""",(uid,))]


@app.post("/api/ideas")
def save_idea(req:Request,data:Idea):
    with closing(connect()) as c:
        uid,_=account(c,req)
        if uid!=data.owner or not data.body.strip():
            raise HTTPException(400,"请确认空间并填写想法")
        if data.pid:
            owned(c,req,data.pid)
        c.execute("BEGIN IMMEDIATE")
        iid=data.id
        if iid:
            if not c.execute("UPDATE ideas SET body=? WHERE id=? AND uid=?",(data.body,iid,uid)).rowcount:
                raise HTTPException(404,"找不到笔记")
        else:
            iid=c.execute("INSERT INTO ideas(uid,body) VALUES(?,?)",(uid,data.body)).lastrowid
        c.execute("INSERT OR REPLACE INTO idea_meta VALUES(?,?,?,?)",(iid,data.title,data.tags,data.pid))
        c.commit()
        return {"id":iid}


def note(c,req,iid):
    uid,_=account(c,req)
    row=c.execute("SELECT body FROM ideas WHERE id=? AND uid=?",(iid,uid)).fetchone()
    if not row:
        raise HTTPException(404,"找不到笔记")
    return row[0]


@app.post("/api/ideas/{iid}/delete")
def delete_note(iid:int,req:Request):
    with closing(connect()) as c:
        c.execute("BEGIN IMMEDIATE")
        note(c,req,iid)
        c.execute("DELETE FROM searches WHERE iid=?",(iid,))
        c.execute("DELETE FROM idea_meta WHERE iid=?",(iid,))
        c.execute("DELETE FROM ideas WHERE id=?",(iid,))
        c.commit()
    return {}


@app.get("/api/ideas/{iid}/history")
def searches(iid:int,req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        note(c,req,iid)
        return [dict(id=sid,day=day,**json.loads(data)) for sid,day,data in
                c.execute("SELECT id,day,data FROM searches WHERE iid=? ORDER BY id DESC",(iid,))]


@app.post("/api/ideas/{iid}/search")
def find_works(iid:int,req:Request,prompt:Prompt):
    with closing(connect()) as c:
        note(c,req,iid)
        if not prompt.text.strip() or len(prompt.text)>120:
            raise HTTPException(400,"请输入 1 至 120 字的检索词")
        try:
            data=research.search(prompt.text.strip())
        except ValueError:
            raise HTTPException(502,"两个检索服务暂不可用，请稍后重试。历史记录仍可查看。")
        note(c,req,iid)
        c.execute("INSERT INTO searches(iid,day,data) VALUES(?,?,?)",(iid,date.today().isoformat(),json.dumps(data)))
        return {}


@app.post("/api/ideas/{iid}/compare/{sid}/{num}")
def compare_work(iid:int,sid:int,num:int,req:Request):
    with closing(connect()) as c:
        idea=note(c,req,iid)
        row=c.execute("SELECT data FROM searches WHERE iid=? AND id=?",(iid,sid)).fetchone()
        if not row or not 0<=num<len(json.loads(row[0])['results']):
            raise HTTPException(404,"未找到研究条目")
        data=json.loads(row[0])
        item=data['results'][num]
        return checked(research.compare,idea,item)

class Labels(BaseModel):
    folder:str=Field(max_length=80)
    tags:str=Field(max_length=300)
    favorite:bool


@app.post("/api/papers/{pid}/labels")
def labels(pid:int, data:Labels, req:Request):
    with closing(connect()) as c:
        owned(c,req,pid)
        c.execute("""INSERT INTO labels(pid,folder,tags,favorite) VALUES(?,?,?,?)
            ON CONFLICT(pid) DO UPDATE SET folder=excluded.folder,tags=excluded.tags,favorite=excluded.favorite""",
            (pid,data.folder.strip(),data.tags.strip(),data.favorite))
        return {}


@app.get("/api/papers/{pid}/stats")
def stats(pid:int, req:Request,res:Response):
    res.headers["Cache-Control"]="no-store"
    with closing(connect()) as c:
        owned(c,req,pid)
        seconds=c.execute("SELECT seconds FROM labels WHERE pid=?",(pid,)).fetchone()
        return dict(seconds=seconds[0] if seconds else 0)

app.mount("/", StaticFiles(directory=root / "static", html=True))
