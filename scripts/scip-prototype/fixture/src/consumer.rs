pub fn qualified() -> u32 {
    crate::provider::build()
}

pub fn block_import() -> u32 {
    use crate::provider::NUMBER as LOCAL;
    LOCAL
}

pub const FROM_CONST: u32 = crate::provider::NUMBER;
pub static FROM_STATIC: u32 = crate::provider::build();

pub fn typed_method() -> u32 {
    crate::bridge::make().read()
}

pub fn through_facade() -> u32 {
    crate::facade::renamed()
}

macro_rules! forward {
    ($call:path) => {
        $call()
    };
}

pub fn macro_argument() -> u32 {
    forward!(crate::provider::build)
}

#[cfg(feature = "unresolved_probe")]
pub fn unresolved() {
    crate::provider::does_not_exist();
}
