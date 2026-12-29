FROM ubuntu:latest
WORKDIR /app
COPY goat-linux /usr/local/bin/goat
COPY THIRD_PARTY_LICENSES.md /app/THIRD_PARTY_LICENSES.md
COPY web/dist /app/web/dist
RUN chmod +x /usr/local/bin/goat
ENTRYPOINT ["/usr/local/bin/goat"]
