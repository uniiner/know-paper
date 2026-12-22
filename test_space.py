import os, tempfile, unittest
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient

folder = tempfile.TemporaryDirectory()
os.environ["ZHIYAN_DB"] = str(Path(folder.name)/"test.db")
from app import app, connect


class SpaceTest(unittest.TestCase):
    def setUp(self):
        import app as server
        from contextlib import closing
        server.db = str(Path(folder.name)/(self._testMethodName+".sqlite3"))
        with closing(server.sqlite3.connect(os.environ["ZHIYAN_DB"])) as source, closing(connect()) as target:
            source.backup(target)

    def test_flow(self):
        client = TestClient(app, base_url="http://localhost")
        def space():
            return client.get("/api/space").json()
        def post(action, owner, body=""):
            return client.post("/api/space", json=dict(action=action,owner=owner,body=body))
        def auth(mode, name="alice", password="test-pass"):
            return client.post("/api/auth/"+mode,json=dict(name=name,password=password))
        self.assertIn("知研",client.get("/").text)
        self.assertEqual(space()["uid"],0)
        self.assertEqual(post("idea",0,"本地").json()["ideas"],["本地"])
        self.assertEqual(auth("register").status_code,200)
        uid=space()["uid"]
        self.assertNotEqual(uid,0)
        self.assertEqual(space()["ideas"],[])
        self.assertEqual(post("idea",0,"误写").status_code,409)
        post("idea",uid,"alice note")
        self.assertEqual(auth("register").status_code,409)
        with patch("app.time") as clock:
            clock.time.return_value=100000
            post("start",uid)
        with patch("app.time") as clock:
            clock.time.return_value=100005
            self.assertEqual(post("tick",uid).json()["seconds"],5)
            clock.time.return_value=100005
            self.assertEqual(post("tick",uid).json()["seconds"],5)
        self.assertEqual(post("sign",uid).status_code,400)
        with connect() as c:
            c.execute("UPDATE days SET seconds=1800 WHERE uid=?", (uid,))
        c.close()
        self.assertEqual(post("sign",uid).json()["signed"],1)
        self.assertEqual(post("sign",uid).status_code,400)
        auth("logout")
        self.assertEqual(space()["ideas"],["本地"])
        self.assertEqual(auth("login",password="wrong-password").status_code,401)
        auth("register","bob")
        self.assertEqual(space()["ideas"],[])
        self.assertEqual(space()["signed"],0)
        post("idea",space()["uid"],"bob note")
        auth("logout")
        auth("login")
        self.assertEqual(space()["ideas"],["alice note"])
        self.assertEqual(space()["signed"],1)

    def test_library(self):
        import io, zipfile, pymupdf
        client = TestClient(app,base_url="http://localhost")
        def send(raw, name="paper.pdf"):
            return client.post("/api/papers",params={"owner":0,"filename":name},content=raw)
        with pymupdf.open() as doc:
            page=doc.new_page()
            self.assertEqual(send(doc.tobytes()).status_code,400)
            page.insert_text((50,50),"Methods")
            doc.new_page().insert_text((50,50),"Results")
            raw=doc.tobytes()
        self.assertEqual(send(b"bad").status_code,400)
        self.assertEqual(send(raw,"test.doc").status_code,400)
        self.assertEqual(client.post("/api/papers?owner=0&link=https://example.org/abs/1706.03762").status_code,400)
        with patch("papers.download",return_value=("1706.03762",raw)):
            pid=client.post("/api/papers?owner=0&link=https://arxiv.org/abs/1706.03762").json()["id"]
        self.assertEqual(send(raw).status_code,409)
        path=f"/api/papers/{pid}"
        self.assertEqual(client.get(path).json(),["Methods","Results"])
        self.assertEqual(client.get(path+"?original=true").content,raw)
        page=path+"/pages/1"
        self.assertTrue(client.get(page).content.startswith(b"\x89PNG"))
        self.assertEqual(client.get(path+"/pages/3").status_code,404)
        with patch("tutor.infer",return_value={"data":{"chinese":"研究方法"}}) as model:
            for _ in range(2):
                self.assertEqual(client.post(page+"/translate").json(),{"text":"研究方法"})
            self.assertEqual(model.call_count,1)
            self.assertIn("Methods",model.call_args.args[1])
            self.assertNotIn("Results",model.call_args.args[1])
            self.assertEqual(client.post(path+"/pages/0/translate").status_code,404)
        stream=io.BytesIO()
        with zipfile.ZipFile(stream,"w") as z:
            z.writestr("word/document.xml","<document><p><t>中文标题</t></p><tbl><p><t>表格</t></p></tbl></document>")
        word=send(stream.getvalue(),"sample.docx").json()["id"]
        self.assertEqual(client.get(f"/api/papers/{word}").json(),["中文标题\n表格"])
        self.assertEqual(len(client.get("/api/papers").json()),2)
        client.post("/api/auth/register",json={"name":"reader","password":"test-pass"})
        self.assertEqual(client.get("/api/papers").json(),[])
        self.assertEqual(client.get(page).status_code,404)
        self.assertEqual(client.post(page+"/translate").status_code,404)
        self.assertEqual(client.get(path+"?original=true").status_code,404)
        self.assertEqual(client.get(path).status_code,404)
        self.assertEqual(send(raw).status_code,409)

    def test_stages(self):
        import app as server
        import json
        from contextlib import closing
        client=TestClient(app,base_url="http://localhost")
        with closing(connect()) as c:

            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",(json.dumps(["study text"]),)).lastrowid
            base=f"/api/papers/{pid}/study"
            self.assertEqual(client.get(base).json()["overview"]["status"],"queued")
            self.assertEqual(client.post(base+"/course").status_code,409)
            with patch("tutor.generate",side_effect=ValueError):
                server.process(c)
            self.assertEqual(client.get(base).json()["overview"]["status"],"failed")
            client.post(base+"/overview")
            with patch("tutor.generate",return_value={"data":{"summary":"test"}}) as gen:
                server.process(c)
                self.assertNotIn("course",client.get(base).json())
                client.post(base+"/overview")
                self.assertFalse(server.process(c))
                client.post(base+"/course")
                client.post(base+"/course")
                server.process(c)
                self.assertEqual(client.get(base).json()["course"]["status"],"ready")
                self.assertFalse(server.process(c))
                self.assertEqual(gen.call_count,2)
            client.post("/api/auth/register",json={"name":"reader2","password":"test-pass"})
            self.assertEqual(client.get(base).status_code,404)
            self.assertEqual(client.post(base+"/course").status_code,404)

    def test_chat(self):
        import tutor
        from contextlib import closing
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",('["training on eight GPUs"]',)).lastrowid
        base=f"/api/papers/{pid}/chat"
        client=TestClient(app,base_url="http://localhost")
        with patch("tutor.infer",return_value={'data':{'answer':'eight','quote':'training on eight GPUs'}}):
            r=client.post(base,json={'text':'training GPUs?'})
            self.assertEqual(r.json()['refs'][0]['page'],1)
        self.assertEqual(tutor.ask(['training data'],'bicycle',[])['refs'],[])
        self.assertEqual(len(client.get(base).json()),1)
        client.post("/api/auth/register",json={"name":"mentor","password":"test-pass"})
        self.assertEqual(client.get(base).status_code,404)
        self.assertEqual(client.post(base,json={'text':'test'}).status_code,404)

    def test_passage(self):
        from contextlib import closing
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",('["alpha","beta"]',)).lastrowid
        client=TestClient(app,base_url="http://localhost")
        path=f"/api/papers/{pid}/explain"
        with patch("tutor.infer",return_value={"data":{"meaning":"ok"}}) as model:
            for mode in ("text","math","experiment"):
                self.assertEqual(client.post(path,json=dict(page=1,mode=mode,text="alpha")).status_code,200)
            for page,mode in [(2,"math"),(3,"text"),(1,"unknown")]:
                self.assertEqual(client.post(path,json=dict(page=page,mode=mode,text="alpha")).status_code,400)
            client.post("/api/auth/register",json={"name":"readtest","password":"test-pass"})
            self.assertEqual(client.post(path,json=dict(page=1,mode="text",text="alpha")).status_code,404)
            self.assertEqual(model.call_count,3)

    def test_knowledge(self):
        import json, knowledge
        from contextlib import closing
        pages=["1 Introduction\nAttention models compute weights.\n2 Methods\nMore words."]
        self.assertEqual(knowledge.outline(["第一章 绪论\n正文"])[0]["title"],"第一章 绪论")
        self.assertTrue(knowledge.outline(["some text"])[0]["fallback"])
        self.assertEqual(len(knowledge.outline(["1 Methods\n3.4 Score\n2 Results"])),2)
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",(json.dumps(pages),)).lastrowid
        client=TestClient(app,base_url="http://localhost")
        path=f"/api/papers/{pid}/knowledge"
        def ask(term,section=0):
            return client.post(path,json=dict(section=section,term=term))
        note=dict(meaning="向量计算",example="注意力示例",prerequisites=["向量"])
        with patch("tutor.infer",side_effect=[{"data":{"terms":["Attention","madeup","More words"]}},
                                              {"data":note},{"data":dict(note,prerequisites=[])}]) as model:
            self.assertEqual([t["name"] for t in ask("").json()],["Attention"])
            self.assertEqual(ask("Attention").json(),note)
            self.assertEqual(ask("向量").status_code,200)
            self.assertEqual(ask("向量").status_code,200)
            self.assertEqual(ask("madeup").status_code,400)
            self.assertEqual(ask("",8).status_code,404)
            self.assertEqual(model.call_count,3)
            self.assertIn("向量",client.get(path).json()[0]["notes"])
            client.post("/api/auth/register",json={"name":"maptest","password":"test-pass"})
            self.assertEqual(client.get(path).status_code,404)
            self.assertEqual(ask("向量").status_code,404)

    def test_coaching(self):
        from contextlib import closing
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",('["test source"]',)).lastrowid
        client=TestClient(app,base_url="http://localhost")
        path=f"/api/papers/{pid}/coach"
        with patch("tutor.infer",return_value={"data":{"feedback":"说得具体","question":"怎样验证？"}}) as model:
            self.assertEqual(client.post(path,json=dict(topic=1,text="计算权重")).json()["question"],"怎样验证？")
            self.assertIn("计算权重",model.call_args.args[1])
            self.assertIn("test source",model.call_args.args[1])
            caution=client.post(path,json=dict(topic=2,text="一定越多越好")).json()
            self.assertTrue(caution["caution"])
            self.assertIn("反例",caution["feedback"])
            self.assertEqual(client.post(path,json=dict(topic=3,text="abc")).status_code,422)
            self.assertEqual(client.post(path,json=dict(topic=0,text="  ")).status_code,400)
            client.post("/api/auth/register",json={"name":"coachtest","password":"test-pass"})
            self.assertEqual(client.post(path,json=dict(topic=0,text="abc")).status_code,404)
            self.assertEqual(model.call_count,2)

    def test_summary(self):
        import tutor
        from contextlib import closing
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,content) VALUES(0,?)",('["A study"]',)).lastrowid
        base=f"/api/papers/{pid}/summary"
        client=TestClient(app,base_url="http://localhost")
        self.assertEqual(client.post(base,json={"text":"分成两句。还有第二句。"}).status_code,400)
        with patch("tutor.infer",return_value={"data":{"problem":"断点续学","method":"本地缓存","result":"没写过的结果","feedback":"缺少结论"}}):
            r=client.post(base,json={"text":"为了实现断点续学，采用本地缓存。"})
            self.assertEqual(r.json()["hits"],["problem","method"])

    def test_intervals(self):
        from contextlib import closing
        from datetime import date,timedelta
        import json
        client=TestClient(app,base_url="http://localhost")
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,title,content) VALUES(0,'study','[]')").lastrowid
            row={"data":{"lessons":[dict(answer=0,options=["a","b"])]}}
            c.execute("INSERT INTO analysis(pid,stage,status,result) VALUES(?,'course','ready',?)",(pid,json.dumps(row)))
        path=f'/api/papers/{pid}/review'
        for n,days in enumerate([1,3,7,15,30,30,1]):
            for _ in range(2):
                r=client.post(path,json={"attempt":str(n),"answers":{"0":int(n==6)}})
                self.assertEqual(r.status_code,200)
            q=client.get('/api/review').json()[0]['lessons'][0]
            self.assertEqual(q['total'],n+1)
            self.assertEqual(q['due'],(date.today()+timedelta(days=days)).isoformat())
        self.assertEqual(q['mistakes'],1)
        self.assertEqual(q['streak'],0)
        client.post('/api/auth/register',json={'name':'separate','password':'test-pass'})
        self.assertEqual(client.get('/api/review').json(),[])
        self.assertEqual(client.post(path,json={"attempt":"foreign","answers":{"0":0}}).status_code,404)

    def test_ideas_and_folders(self):
        from contextlib import closing
        client=TestClient(app,base_url="http://localhost")
        with closing(connect()) as c:
            pid=c.execute("INSERT INTO papers(uid,title,content) VALUES(0,'study','[]')").lastrowid
        labels=f'/api/papers/{pid}/labels'
        label=dict(folder="阅读",tags="a,b",favorite=True)
        self.assertEqual(client.post(labels,json=label).status_code,200)
        self.assertEqual(client.get('/api/papers').json()[0]['folder'],'阅读')
        data=dict(title='idea',body='private text',owner=0,tags='t',pid=pid)
        iid=client.post('/api/ideas',json=data).json()['id']
        base=f'/api/ideas/{iid}'
        data.update(id=iid,body='updated')
        client.post('/api/ideas',json=data)
        self.assertEqual(client.get('/api/ideas').json()[0]['body'],'updated')
        with patch('research.search',return_value=dict(results=[],errors=[],query='sparse attention')) as search:
            client.post(base+'/search',json={'text':'sparse attention'})
            search.assert_called_once_with('sparse attention')
        self.assertEqual(len(client.get(base+'/history').json()),1)
        client.post('/api/auth/register',json={'name':'second','password':'test-pass'})
        self.assertEqual(client.get('/api/ideas').json(),[])
        self.assertEqual(client.post(labels,json=label).status_code,404)
        self.assertEqual(client.get(base+'/history').status_code,404)
        self.assertEqual(client.post(base+'/delete',json={}).status_code,404)
        client.post('/api/auth/logout')
        self.assertEqual(client.post(base+'/delete',json={}).status_code,200)
        self.assertEqual(client.get('/api/ideas').json(),[])

if __name__=="__main__":
    unittest.main()








