<?php

namespace Convoy\Mail;

use Illuminate\Bus\Queueable;
use Illuminate\Mail\Mailable;
use Illuminate\Mail\Mailables\Content;
use Illuminate\Mail\Mailables\Envelope;
use Illuminate\Support\HtmlString;

class TemplateMail extends Mailable
{
    use Queueable;

    public function __construct(public string $subjectLine, public string $markdownBody)
    {
    }

    public function envelope(): Envelope
    {
        return new Envelope(subject: $this->subjectLine);
    }

    public function content(): Content
    {
        return new Content(
            markdown: 'emails.template',
            with: ['body' => new HtmlString($this->markdownBody)],
        );
    }
}
