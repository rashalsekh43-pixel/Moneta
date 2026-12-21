"""Use only the local Pages test server with a temporary Chromium profile."""
import base64
import datetime
import json
import secrets
import tempfile
import uuid
from playwright.sync_api import sync_playwright

today = datetime.date.today().isoformat()
def ident():
    return str(uuid.uuid4())

wallet,goal,entry=ident(),ident(),ident()
details=[
    ("loan",dict(direction="borrowed",notes="Bus",cents=500,payments=[dict(day=today,cents=100)])),
    ("challenge",dict(days=30,checks=[today],goal="Walk")),
    ("group",dict(members=["One","Two"],entries=[dict(day=today,cents=300,payer=1,title="Tea",shares=[150,150])])),
    ("limit",dict(cents=8000,end=today))
]
record=dict(version=3,state=dict(currency="GBP",theme="dark",name="Local QA",
    transactions=[dict(id=entry,title="Lunch",category="Food",amount=8,type="expense",wallet=wallet,date=today)],
    photos={entry:"data:image/png;base64,"+base64.b64encode(open("insights.png","rb").read()).decode()},
    budgetsByMonth={today[:7]:dict(monthly=1000,categories=dict(Food=200))}),
    books=dict(wallets=[dict(id=wallet,kind="Cash",color="#123456",name="Wallet",opening=10000)],
        transfers=[dict(id=ident(),source=wallet,destination="",cents=200,day=today)],
        trackers=[dict(id=ident(),title=kind,kind=kind,details=dict(start=today,**data),revision=1) for kind,data in details],
        history=[dict(goal=goal,delta=400,recorded=123456)]),
    plans=[dict(id=goal,title="Bike",kind="goal",amount=400,saved=4),
           dict(id=ident(),title="Rent",kind="bill",amount=300,saved=0,due=today,paused=1,category="Other")])
password=secrets.token_urlsafe(24)
errors=[]
with tempfile.TemporaryDirectory() as root,sync_playwright() as pw:
    def launch():
        context=pw.chromium.launch_persistent_context(root,executable_path="/usr/bin/chromium",args=["--no-sandbox","--disable-gpu"],
            reduced_motion="reduce",viewport={"width":390,"height":850})
        p=context.pages[0]
        p.set_default_timeout(120000)
        p.on("pageerror",lambda err:errors.append(str(err)))
        p.on("dialog",lambda d:d.accept(password) if d.type=="prompt" else d.accept())
        p.goto("http://localhost:8790")
        return context,p
    def profile():
        p.click(".dock [data-nav=settings]")
    def restore(file):
        p.set_input_files("#import-file",file)
        with p.expect_navigation():
            p.click("#replace")
        p.wait_for_selector("#recent-transactions [data-edit]")
    def export():
        with p.expect_download() as d:
            p.click("#export-json")
        return d.value.path()

    ctx,p=launch()
    p.click("#skip-setup")
    profile()
    restore(dict(name="backup.json",mimeType="application/json",buffer=json.dumps(record).encode()))
    profile()
    p.check("#encrypt-export")
    encrypted=export()
    assert b"Rent" not in encrypted.read_bytes()
    p.click("#clear-data")
    p.click("#confirm-accept")
    p.wait_for_selector("#recent-transactions [data-edit]",state="detached")
    restore(encrypted)
    ctx.close()
    ctx,p=launch()
    p.wait_for_selector("body.dark #recent-transactions [data-edit]")
    assert not p.is_visible("#onboarding")
    profile()
    saved=json.loads(export().read_text())
    for key in ("state","books","plans"):
        assert saved[key]==record[key],key
    assert not errors,errors
    print("Encrypted restore and browser restart passed")
    ctx.close()
