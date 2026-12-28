class Staffer < ApplicationRecord
  has_many :shifts, dependent: :restrict_with_exception
end
