Setup: pip install numpy pandas colour-science ; gcc -O3 -march=native -ffast-math -shared -fPIC post.c -o post.so -lm
Test: python3 test_exp06.py . Full exp06 run: python3 main.py (~35 min on 2 cores), then python3 ana.py gate
Only file paths and the ISSA loader differ from the exp06.py hashed in summary.json.
phones/: 31 rows = 400-700 nm at 10 nm, columns R G B (inferred from peaks). Source ohlab.kic.ac.jp mobilespec_database, licence unknown: do not publish or commit.
issa.csv.gz: ISSA v4, doi 10.6084/m9.figshare.28228571, CC BY 4.0. loc 2 = cheek, 6 = forehead.
