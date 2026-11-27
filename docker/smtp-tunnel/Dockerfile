FROM alpine:3.24.4@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
RUN apk add --no-cache openssh-client socat \
    && adduser -D -u 1000 tunnel
COPY --chmod=755 conectar.sh /usr/local/bin/conectar-smtp
USER tunnel
ENTRYPOINT ["socat"]
CMD ["TCP-LISTEN:1587,bind=127.0.0.1,reuseaddr,fork,max-children=4", "EXEC:/usr/local/bin/conectar-smtp,nofork"]
