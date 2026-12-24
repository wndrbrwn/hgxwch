#!/usr/bin/env bash
# VHS 예고편 초안을 만든다. 결과: client/press/trailer.mp4 (커밋하지 않는다)
# 쓰는 법: cd client && npm run build:tour && FFMPEG=<ffmpeg 경로> bash scripts/press/trailer.sh
# ffmpeg는 libopenmpt가 든 것이어야 한다. 설치 없이: uv run --with imageio-ffmpeg python -c "import imageio_ffmpeg as f;print(f.get_ffmpeg_exe())"
set -euo pipefail
cd "$(dirname "$0")/../.."
F=${FFMPEG:-ffmpeg}; A=public/assets; I=../docs/store/images
mkdir -p press/{clips,st,cards,seg,tmp}
if [ -z "${SKIP_CLIPS:-}" ]; then
  python3 -m http.server 5266 -d dist-tour >/dev/null 2>&1 & W=$!
  trap 'kill $W' EXIT; sleep 1
  node scripts/press/clips.mjs; node scripts/press/cards.mjs
fi
"$F" -v error -y -i press/cover2x.png -vf scale=630:500:flags=lanczos $I/itch_cover.png
rm -f press/seg/*; n=0; : > press/list.txt
add(){ n=$((n+1)); local o; o=$(printf 'seg/%02d.mp4' $n); "$F" -v error -y "$@" -an -c:v libx264 -crf 16 -preset fast "press/$o"; echo "file '$o'" >> press/list.txt; }
END=",format=yuv420p,fps=30,setsar=1"
clip(){ add -ss "$2" -t "$3" -i "press/clips/$1.webm" -vf "${4:-null},scale=1280:720$END"; }  # 이름 시작초 길이 [자르기]
card(){ add -loop 1 -t "$2" -i "press/cards/$1.png" -vf "null$END"; }
black(){ add -f lavfi -t "$1" -i color=black:s=1280x720 -vf "null$END"; }
NEAR=crop=860:484:215:30; PC=crop=664:498:308:111,scale=960:720,pad=1280:720:160:0

black 1; clip alley 3 7; card c1 3; clip chat 2.5 5; clip chat 16 7 $NEAR
card c2 3.5; clip letter 21 7 crop=800:450:240:90; card c3 3.5; clip rules 19 5 $NEAR
clip chat 68 6 $NEAR; clip room 9 5; clip walk 12.5 9 $PC; card c4 3; black 2; clip title 4 6; black 1
"$F" -v error -y -f concat -safe 0 -i press/list.txt -c copy press/cut.mp4

# 음악은 8초에 들어와 마지막 자막 앞에서 끊긴다. 그 뒤에는 테이프 잡음만 남는다
"$F" -v error -y -i press/cut.mp4 -f libopenmpt -i $A/music/222.MOD -stream_loop -1 -i $A/sfx/tape_hiss.wav -i $A/sfx/modem_connect.wav -i $A/sfx/keyboard_typing.wav -filter_complex "
[0:v]rgbashift=rh=2:bh=-2:edge=smear,noise=alls=9:allf=t,eq=saturation=0.92:contrast=1.03,drawbox=enable='lt(mod(t,17),0.12)':x=0:y=560:w=iw:h=6:color=white@0.35:t=fill,format=yuv420p[v];
[1:a]aresample=48000,atrim=0:53,asetpts=PTS-STARTPTS,lowpass=f=7000,highpass=f=90,volume=0.55,afade=t=in:d=4,afade=t=out:st=51.5:d=1.5,adelay=8000:all=1[m];
[2:a]aresample=48000,volume=0.5,atrim=0:73[h];
[3:a]aresample=48000,atrim=0:5,volume=0.35,afade=t=out:st=4:d=1,adelay=11000:all=1[d];
[4:a]aresample=48000,atrim=0:5,volume=0.4,adelay=16500:all=1[k];
[m][h][d][k]amix=inputs=4:normalize=0:duration=longest,alimiter=limit=0.8[a]" -map "[v]" -map "[a]" -shortest \
  -c:v libx264 -crf 21 -preset medium -c:a aac -b:a 160k -movflags +faststart press/trailer.mp4
