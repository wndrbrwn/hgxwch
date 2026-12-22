# 서버 이미지. 빌드 컨텍스트는 저장소 루트다 (content/를 이미지에 넣기 위해).
#   docker build -f server/Dockerfile -t hgxwch-server .
FROM python:3.12-slim

COPY --from=ghcr.io/astral-sh/uv:latest /uv /usr/local/bin/uv

WORKDIR /app
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy PYTHONUNBUFFERED=1

# 의존성 먼저 (캐시)
COPY server/pyproject.toml server/uv.lock ./server/
RUN cd server && uv sync --frozen --no-dev

COPY server/app ./server/app
# 게임 콘텐츠는 읽기 전용으로 이미지에 포함한다
COPY content ./content

ENV CONTENT_DIR=/app/content PATH="/app/server/.venv/bin:$PATH"
WORKDIR /app/server
EXPOSE 8000
# Render는 PORT를 넣어 준다. 프록시 뒤라서 X-Forwarded-For로 실제 접속 주소를 받는다 (IP별 요청 제한).
# FORWARDED_ALLOW_IPS는 믿을 프록시 주소. "*"이면 X-Forwarded-For 맨 앞 주소를 쓰므로 헤더를 꾸며 제한을 피할 수 있다
# (정상 사용자가 막히지는 않는다). 배포 뒤 프록시 대역을 확인하면 그 대역(CIDR)으로 좁힌다.
# 프록시 없이 직접 열면(Oracle VM 등) 127.0.0.1로 바꾼다
ENV FORWARDED_ALLOW_IPS="*"
CMD ["sh", "-c", "uvicorn app.main:create_app --factory --host 0.0.0.0 --port ${PORT:-8000} --proxy-headers"]
