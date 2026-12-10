#[cfg(not(test))]
pub fn configured() -> u32 {
    crate::prod_provider::build()
}

#[cfg(test)]
pub fn configured() -> u32 {
    crate::test_provider::build()
}
