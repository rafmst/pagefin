.PHONY: dev backend frontend build test run

dev:
	@$(MAKE) -j2 backend frontend

backend:
	go run -buildvcs=false ./cmd/pagefin

frontend:
	npm --prefix web run dev

build:
	npm --prefix web run build
	go build -buildvcs=false -o bin/pagefin ./cmd/pagefin

test:
	go test -race ./...

run:
	./bin/pagefin
