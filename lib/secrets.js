import Secret from 'gi://Secret';

const SCHEMA = Secret.Schema.new(
    'be.connectai.invoiceninja-timer',
    Secret.SchemaFlags.NONE,
    { 'instance': Secret.SchemaAttributeType.STRING }
);

const ATTRS = { 'instance': 'default' };
const LABEL = 'Invoice Ninja Timer API token';

export function getToken() {
    return new Promise((resolve, reject) => {
        Secret.password_lookup(SCHEMA, ATTRS, null, (_source, result) => {
            try {
                resolve(Secret.password_lookup_finish(result));
            } catch (e) {
                reject(e);
            }
        });
    });
}

export function setToken(token) {
    return new Promise((resolve, reject) => {
        Secret.password_store(
            SCHEMA, ATTRS, Secret.COLLECTION_DEFAULT, LABEL, token, null,
            (_source, result) => {
                try {
                    Secret.password_store_finish(result);
                    resolve();
                } catch (e) {
                    reject(e);
                }
            }
        );
    });
}

export function clearToken() {
    return new Promise((resolve, reject) => {
        Secret.password_clear(SCHEMA, ATTRS, null, (_source, result) => {
            try {
                Secret.password_clear_finish(result);
                resolve();
            } catch (e) {
                reject(e);
            }
        });
    });
}
