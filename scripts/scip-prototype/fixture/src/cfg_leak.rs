#[cfg(not(test))]
pub fn configured() {
    crate::bridge::make();
}

#[cfg(test)]
pub fn configured() {
    crate::facade::renamed();
}
