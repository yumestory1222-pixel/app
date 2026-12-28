"""chrome/ 폴더를 내려받기용 chrome-widget.zip으로 묶음. 내용이 같으면 파일도 똑같이 나옴"""
import pathlib
import zipfile

here = pathlib.Path(__file__).resolve().parent
with zipfile.ZipFile(here.parent / 'chrome-widget.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(here.iterdir()):
        if f.suffix in {'.json', '.html', '.js', '.png'}:
            z.writestr(zipfile.ZipInfo(f'todo-chrome-widget/{f.name}', (2026, 1, 1, 0, 0, 0)), f.read_bytes(), zipfile.ZIP_DEFLATED)
