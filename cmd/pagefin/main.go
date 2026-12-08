package main

import (
	"flag"
	"log"
	"net/http"
	"os"
	"time"
)

func main() {
	addr := flag.String("addr", "127.0.0.1:8080", "HTTP listen address")
	data := flag.String("data", "data/pagefin.json", "Pagefin data file")
	web := flag.String("web", "web/dist", "built frontend directory")
	flag.Parse()
	app, err := newApp(*data, os.DirFS(*web))
	if err != nil {
		log.Fatal(err)
	}
	server := &http.Server{Addr: *addr, Handler: app.routes(), ReadHeaderTimeout: 5 * time.Second, ReadTimeout: 20 * time.Second, IdleTimeout: 60 * time.Second, MaxHeaderBytes: 32 << 10}
	log.Printf("Pagefin listening on %s", *addr)
	log.Fatal(server.ListenAndServe())
}
