# Regenerates the openpyxl-built Excel fixtures used by stability.cjs (needs: pip install openpyxl).
# The JSON, empty/random, LibreOffice re-saved and uppercase-extension fixtures were made by hand; see the header of stability.cjs.
import openpyxl, datetime, sys, os, json, copy
OUT=sys.argv[1] if len(sys.argv)>1 else os.path.join(os.path.dirname(__file__),"fixtures")
os.makedirs(OUT,exist_ok=True)
H={'Project':['Project title','Focal question','Reference date','Distribution status','Evidence note'],
'Domains':['Domain ID','Name','Angle','Lead','Subtitle','Paragraphs','Risk','Response','Question'],
'Signals':['Signal ID','Name','Primary domain ID','STEEP','Time window ID','Classification','Description'],
'Links':['Link ID','From ID','To ID','Relation type'],
'Scenarios':['Scenario ID','Name','Kind','Subtitle','Lead','Narrative','Risk','Response','Watch','Focus domain IDs'],
'Checkpoints':['Window ID','Label','Order']}
STEEP=['Social','Technological','Economic','Environmental','Political']
CL=['Emerging signal','Structural driver','Decision practice']
def book(nd,ns,nsc,nw,name='Fictional',angle=True,date=False,longname=None,links=True):
    wb=openpyxl.Workbook(); wb.remove(wb.active)
    rows={k:[] for k in H}
    rows['Project'].append(['Fictional '+name, 'What if?', datetime.date(2026,1,1) if date else '2026-01-01','synthetic','Invented'])
    for i in range(nd):
        rows['Domains'].append([f'd{i}',longname if (longname and i==0) else f'Domain {i} name',(-90+i*360/nd) if angle else None,'Lead text','Sub','Para one\nPara two','Risk','Resp','Q?'])
    for i in range(nw): rows['Checkpoints'].append([f'w{i}',f'{2026+i*2}–{2027+i*2}',i+1])
    for i in range(ns): rows['Signals'].append([f's{i}',longname if (longname and i==0) else f'Signal {i}',f'd{i%nd}',STEEP[i%5],f'w{i%nw}',CL[i%3],'Desc'])
    if links:
      for i in range(ns):
        if nd>1: rows['Links'].append([f'l{i}',f's{i}',f'd{(i+1)%nd}','signal-domain'])
      if nd>1:
        for i in range(nd): rows['Links'].append([f'ld{i}',f'd{i}',f'd{(i+1)%nd}','domain-domain'])
    for i in range(nsc): rows['Scenarios'].append([f'sc{i}',f'Future {i}','preferred' if i==nsc-1 and nsc>1 else 'plausible','Sub','Lead','Narr one\nNarr two','R','Resp','Watch',f'd{i%nd},d{(i+1)%nd}' if nd>1 else 'd0'])
    for k in H:
        ws=wb.create_sheet(k); ws.append(H[k])
        for r in rows[k]: ws.append(r)
    return wb
def save(wb,n): wb.save(os.path.join(OUT,n))
save(book(5,12,3,3),'openpyxl-sharedstrings.xlsx')
save(book(5,12,3,3,date=True),'excel-date-cell.xlsx')
save(book(5,12,3,3,angle=False),'no-angles.xlsx')
save(book(1,1,1,1,links=False),'minimal-1-1-1-1.xlsx')
save(book(2,3,1,1),'two-domains.xlsx')
save(book(80,800,30,30),'max-80-800-30-30.xlsx')
save(book(81,10,2,2),'over-limit-81-domains.xlsx')
save(book(12,60,8,6),'medium-12-60-8-6.xlsx')
save(book(5,12,3,3,longname='Supercalifragilisticexpialidocious'*3+' with a very long tail of words that goes on and on for testing'),'long-names.xlsx')
wb=book(5,12,3,3); wb['Checkpoints']['C2']='=1'; save(wb,'formula.xlsx')
wb=book(5,12,3,3); del wb['Links']; save(wb,'missing-sheet.xlsx')
wb=book(5,12,3,3); wb['Signals']['B1']='Title'; save(wb,'missing-column.xlsx')
wb2=book(5,12,3,3); ws=wb2['Signals']; ws.insert_cols(1); ws['A1']='Notes'; save(wb2,'extra-column-reordered.xlsx')
wb=book(5,12,3,3); wb.move_sheet('Project',offset=5); wb.create_sheet('Scratch',0); save(wb,'sheet-order-extra-sheet.xlsx')
wb=book(5,12,3,3); wb['Signals']['A3']=' s1 '; wb['Domains']['C2']=-90.0; save(wb,'whitespace-and-float.xlsx')
wb=book(5,12,3,3); wb['Scenarios']['J2']='d0, d1 ,'; save(wb,'focus-list-spacing.xlsx')
# Review findings: domain IDs that are JS property names or portfolio IDs, and a ZIP entry that lies about its size.
wb=book(5,12,3,3)
for r,new in [(2,'constructor'),(3,'trust')]:
    old=wb['Domains'].cell(r,1).value; wb['Domains'].cell(r,1).value=new
    for ws in [wb['Signals'],wb['Links'],wb['Scenarios']]:
        for row in ws.iter_rows(min_row=2):
            for c in row:
                if isinstance(c.value,str): c.value=','.join(new if x.strip()==old else x for x in c.value.split(',')) if ws.title=='Scenarios' and c.column==10 else (new if c.value==old else c.value)
save(wb,'reserved-domain-ids.xlsx')
import zipfile, struct
bomb=os.path.join(OUT,'zip-size-lie.xlsx'); save(book(5,12,3,3),'zip-size-lie.xlsx')
with zipfile.ZipFile(bomb) as z: items=[(i.filename,z.read(i.filename)) for i in z.infolist()]
with zipfile.ZipFile(bomb,'w',zipfile.ZIP_DEFLATED) as z:
    for n,d in items: z.writestr(n, d+b'<!--'+b' '*4_000_000+b'-->' if n=='xl/worksheets/sheet2.xml' else d)
data=bytearray(open(bomb,'rb').read()); i=data.find(b'PK\x01\x02')
while i>=0:
    nl=struct.unpack_from('<H',data,i+28)[0]
    if data[i+46:i+46+nl]==b'xl/worksheets/sheet2.xml': struct.pack_into('<I',data,i+24,600)
    i=data.find(b'PK\x01\x02',i+4)
open(bomb,'wb').write(data)

# V75 optional foresight columns (Signals: Source, Impact, Uncertainty; Scenarios: Signal directions, Milestones).
def foresight(bad=False):
    wb=book(5,12,3,3,name='Foresight')
    sg=wb['Signals']; sg['H1']='Source'; sg['I1']='Impact'; sg['J1']='Uncertainty'
    sg['H2']='https://example.org/fictional-report; INT-07 (interview); Workshop W2'; sg['I2']=7 if bad else 5; sg['J2']=4
    sg['I3']=1; sg['J3']=1; sg['I4']=3; sg['H5']='Survey S-12'
    sc=wb['Scenarios']; sc['K1']='Signal directions'; sc['L1']='Milestones'
    sc['K2']='s0 maybe; s99 grows' if bad else 's0 grows; s1 fades; s2 flips'
    sc['K4']='s3 grows'
    sc['L4']='2027: Shared records pilot [s0, s2]; 2029: Common evidence rules [s99]' if bad else '2027: Shared records pilot [s0, s2]; 2029: Common evidence rules; Everyone uses the shared record'
    return wb
save(foresight(),'foresight-fields.xlsx')
save(foresight(bad=True),'foresight-bad-values.xlsx')
