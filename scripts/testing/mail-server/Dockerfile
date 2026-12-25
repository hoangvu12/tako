FROM debian:bookworm-slim
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends dovecot-imapd dovecot-lmtpd openssl postfix && rm -rf /var/lib/apt/lists/*
RUN useradd --system --create-home --home-dir /mail mail-store \
  && mkdir /tls \
  && openssl req -x509 -newkey rsa:2048 -nodes -days 30 -subj /CN=mail.tako-test.example \
    -addext subjectAltName=DNS:mail.tako-test.example,DNS:localhost -keyout /tls/server.key -out /tls/server.crt
COPY main.cf /etc/postfix/main.cf
RUN for port in 465 587; do \
    postconf -M "$port/inet=$port inet n - n - - smtpd" \
    && postconf -P "$port/inet/smtpd_sasl_auth_enable=yes" "$port/inet/smtpd_tls_auth_only=yes"; \
  done \
  && postconf -P 465/inet/smtpd_tls_wrappermode=yes
COPY dovecot.conf users /etc/dovecot/
CMD ["sh", "-c", "postfix start && exec dovecot -F"]
