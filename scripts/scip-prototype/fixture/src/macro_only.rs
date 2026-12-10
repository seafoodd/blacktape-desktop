macro_rules! hidden_call {
    () => {
        crate::provider::build()
    };
}

pub fn expanded() -> u32 {
    hidden_call!()
}
