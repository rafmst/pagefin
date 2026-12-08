FROM node:24-alpine AS web
WORKDIR /src/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

FROM golang:1.26-alpine AS backend
WORKDIR /src
COPY go.mod ./
COPY cmd/ ./cmd/
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/pagefin ./cmd/pagefin

FROM alpine:3.23
COPY --from=backend /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/ca-certificates.crt
COPY --from=backend /out/pagefin /app/pagefin
COPY --from=web /src/web/dist /app/web
EXPOSE 8080
VOLUME /data
ENTRYPOINT ["/app/pagefin", "-addr", "0.0.0.0:8080", "-data", "/data/pagefin.json", "-web", "/app/web"]
