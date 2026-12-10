pub const NUMBER: u32 = 42;

pub const fn build() -> u32 {
    NUMBER
}

pub struct Value;

impl Value {
    pub fn read(&self) -> u32 {
        NUMBER
    }
}
