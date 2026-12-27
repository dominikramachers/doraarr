import net from 'node:net';
import tls from 'node:tls';
import { randomBytes } from 'node:crypto';
import { bareAddress, buildMessage, dotStuff, type InlineImage } from './notify-util.js';

/** Kleiner SMTP-Client ohne Zusatzpaket: TLS (465), STARTTLS (587) oder unverschlüsselt (25), Anmeldung mit PLAIN oder LOGIN. */

export interface SmtpOpts {
  host: string;
  port: number;
  security: 'tls' | 'starttls' | 'none';
  user: string;
  pass: string;
  from: string;
  to: string[];
  subject: string;
  text: string;
  html?: string;
  images?: InlineImage[];
  timeoutMs?: number;
}

interface Reply {
  code: number;
  text: string;
}

class Session {
  sock: net.Socket;
  private buf = '';
  private part: string[] = [];
  private replies: Reply[] = [];
  private waiters: Array<{ ok: (r: Reply) => void; fail: (e: Error) => void }> = [];
  private error: Error | null = null;

  constructor(sock: net.Socket) {
    this.sock = sock;
    this.bind(sock);
  }

  private bind(s: net.Socket): void {
    s.setEncoding('utf8');
    s.on('data', (d: Buffer | string) => this.feed(d.toString()));
    s.on('error', (e) => this.die(e));
    s.on('close', () => this.die(new Error('Der Server hat die Verbindung beendet')));
  }

  private feed(d: string): void {
    this.buf += d;
    let i = this.buf.indexOf('\n');
    while (i >= 0) {
      const line = this.buf.slice(0, i).replace(/\r$/, '');
      this.buf = this.buf.slice(i + 1);
      this.part.push(line);
      if (/^\d{3}( |$)/.test(line)) {
        const r: Reply = { code: Number(line.slice(0, 3)), text: this.part.join('\n') };
        this.part = [];
        const w = this.waiters.shift();
        if (w) w.ok(r);
        else this.replies.push(r);
      }
      i = this.buf.indexOf('\n');
    }
  }

  private die(e: Error): void {
    if (!this.error) this.error = e;
    for (const w of this.waiters.splice(0)) w.fail(e);
  }

  read(): Promise<Reply> {
    const r = this.replies.shift();
    if (r) return Promise.resolve(r);
    if (this.error) return Promise.reject(this.error);
    return new Promise<Reply>((ok, fail) => {
      this.waiters.push({ ok, fail });
    });
  }

  /** `label` steht in Fehlermeldungen statt des Befehls (Anmeldedaten gehören nie in eine Meldung). */
  async cmd(line: string, expect: number[], label: string): Promise<Reply> {
    this.sock.write(line + '\r\n');
    const r = await this.read();
    if (!expect.includes(r.code)) throw new Error(`SMTP ${r.code} bei ${label}: ${r.text.replace(/\n/g, ' ').slice(0, 200)}`);
    return r;
  }

  async upgrade(host: string): Promise<void> {
    this.sock.removeAllListeners('data');
    const t = tls.connect({ socket: this.sock, ...(net.isIP(host) ? {} : { servername: host }) });
    await new Promise<void>((ok, fail) => {
      t.once('secureConnect', () => ok());
      t.once('error', fail);
    });
    this.sock = t;
    this.bind(t);
  }
}

export async function sendMail(o: SmtpOpts): Promise<void> {
  const sock: net.Socket =
    o.security === 'tls'
      ? tls.connect({ host: o.host, port: o.port, ...(net.isIP(o.host) ? {} : { servername: o.host }) })
      : net.connect({ host: o.host, port: o.port });
  sock.setTimeout(o.timeoutMs ?? 20_000, () => sock.destroy(new Error('Zeitüberschreitung')));
  const s = new Session(sock);
  try {
    const hello = await s.read();
    if (hello.code !== 220) throw new Error(`SMTP ${hello.code} zur Begrüßung: ${hello.text.slice(0, 200)}`);
    let caps = (await s.cmd('EHLO managarr.local', [250], 'EHLO')).text;
    if (o.security === 'starttls') {
      if (!/STARTTLS/i.test(caps)) throw new Error('Der Server bietet kein STARTTLS an');
      await s.cmd('STARTTLS', [220], 'STARTTLS');
      await s.upgrade(o.host);
      caps = (await s.cmd('EHLO managarr.local', [250], 'EHLO')).text;
    }
    if (o.user) {
      if (/AUTH[^\n]*PLAIN/i.test(caps) || !/AUTH[^\n]*LOGIN/i.test(caps)) {
        await s.cmd('AUTH PLAIN ' + Buffer.from(`\0${o.user}\0${o.pass}`).toString('base64'), [235], 'der Anmeldung');
      } else {
        await s.cmd('AUTH LOGIN', [334], 'der Anmeldung');
        await s.cmd(Buffer.from(o.user).toString('base64'), [334], 'der Anmeldung');
        await s.cmd(Buffer.from(o.pass).toString('base64'), [235], 'der Anmeldung');
      }
    }
    await s.cmd(`MAIL FROM:<${bareAddress(o.from)}>`, [250], 'MAIL FROM');
    for (const r of o.to) await s.cmd(`RCPT TO:<${r}>`, [250, 251], 'RCPT TO');
    await s.cmd('DATA', [354], 'DATA');
    const msg = buildMessage({ from: o.from, to: o.to, subject: o.subject, text: o.text, html: o.html, images: o.images, date: new Date(), id: `${randomBytes(12).toString('hex')}@managarr` });
    s.sock.write(dotStuff(msg) + '.\r\n');
    const done = await s.read();
    if (done.code !== 250) throw new Error(`SMTP ${done.code} beim Senden: ${done.text.replace(/\n/g, ' ').slice(0, 200)}`);
    await s.cmd('QUIT', [221], 'QUIT').catch(() => undefined);
  } finally {
    sock.destroy();
  }
}
