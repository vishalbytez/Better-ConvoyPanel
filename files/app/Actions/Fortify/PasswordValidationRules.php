<?php

namespace Convoy\Actions\Fortify;

use Laravel\Fortify\Rules\Password;

trait PasswordValidationRules
{
    /**
     * Get the validation rules used to validate passwords.
     */
    protected function passwordRules(): array
    {
        return ['required', 'string', 'max:191', (new Password)->length(8)->requireUppercase()->requireNumeric(), 'confirmed'];
    }
}
